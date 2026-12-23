import { evictDurableObject, runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { fourReversi } from "@tetraboard/four-reversi";
import { publicEloRating, publicSkillRating, rateElo, rateSkill } from "@tetraboard/rating";
import type { GameRoomRpc } from "@tetraboard/realtime-api";
import { reversi } from "@tetraboard/reversi";
import { afterEach, assert, expect, test, vi } from "vitest";
import { readAlarm, runAlarmLikeProduction } from "./alarm.ts";
import { connect, pendingPlayer, snapshot, unwrap } from "./rated-room-fixture.ts";

type Room = DurableObjectStub & GameRoomRpc;
type Game = { id: string; defaultSettings: unknown; seats: { max: number } };

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function start(roomId: string, game: Game = reversi) {
  vi.useFakeTimers({ toFake: ["Date"] });
  const now = Date.now();
  const room: Room = exports.GameRoom.getByName(roomId);
  const seats = Array.from({ length: game.seats.max }, (_, seat) => ({
    kind: "human" as const,
    playerId: `${roomId}-${seat}`,
    rating: game.id === reversi.id ? 1400 + seat * 100 : 24 + seat,
    sigma: game.id === reversi.id ? null : 4,
    games: 0,
  }));
  await env.DB.batch(
    seats.flatMap(({ playerId }) => [
      env.DB.prepare("INSERT INTO accounts (id, created_at) VALUES (?, ?)").bind(playerId, now),
      env.DB.prepare("INSERT INTO rated_entries VALUES (?, ?, ?, ?)").bind(
        playerId,
        game.id,
        roomId,
        now,
      ),
    ]),
  );
  unwrap(
    await room.createRated({ roomId, gameId: game.id, settings: game.defaultSettings, seats }),
  );
  for (const { playerId } of seats) await connect(room, playerId);
  const { startsAt } = await snapshot(room);
  assert(startsAt !== null);
  vi.setSystemTime(startsAt);
  await runAlarmLikeProduction(room);
  return { room, seats };
}

async function finish(room: Room) {
  const playerId = pendingPlayer(await snapshot(room));
  const result = unwrap(await room.resign({ playerId }));
  assert(result.outcome !== null);
  return result;
}

function storedResult(room: Room) {
  return runInDurableObject(room, (_, { storage }) =>
    storage.sql
      .exec<{
        result: string | null;
        exclusion: string | null;
      }>("SELECT result, exclusion FROM rated")
      .one(),
  );
}

function archived(roomId: string) {
  return env.DB.prepare("SELECT id, rated, rating_exclusion FROM matches WHERE room_id = ?")
    .bind(roomId)
    .first<{ id: string; rated: number; rating_exclusion: string | null }>();
}

function history(matchId: string) {
  return env.DB.prepare(
    "SELECT account_id, rating_before, rating_after, sigma_after, games FROM rating_changes WHERE match_id = ? ORDER BY account_id",
  )
    .bind(matchId)
    .all();
}

function ratings(roomId: string) {
  return env.DB.prepare(
    "SELECT account_id, rating, sigma, games FROM ratings WHERE account_id LIKE ? ORDER BY account_id",
  )
    .bind(`${roomId}-%`)
    .all();
}

function entries(roomId: string) {
  return env.DB.prepare("SELECT COUNT(*) FROM rated_entries WHERE room_id = ?")
    .bind(roomId)
    .first<number>("COUNT(*)");
}

test("リバーシを終局で計算し、再起動と保存の再実行でも一局分だけ書く", async () => {
  const roomId = "rated-result-elo";
  const { room, seats } = await start(roomId);
  await env.DB.prepare("INSERT INTO rated_entries VALUES (?, 'shogi', 'other-result-room', 0)")
    .bind(seats[0]?.playerId)
    .run();
  await evictDurableObject(room);
  const finished = await finish(room);
  const outcome = finished.outcome;
  assert(outcome !== null);
  const [first, second] = outcome.placements.toSorted((a, b) => a.seat - b.seat);
  assert(first && second);
  const expected = rateElo(
    [
      { kind: "human", rating: 1400, games: 0 },
      { kind: "human", rating: 1500, games: 0 },
    ],
    [first.rank, second.rank],
  );
  expect(finished.rated?.saved).toBe(false);
  expect(finished.rated?.result).toEqual({
    excluded: false,
    changes: expected.map((change) =>
      change === null ? null : { rating: publicEloRating(change.rating), games: change.games },
    ),
  });
  const recorded = await storedResult(room);
  expect(recorded).toMatchObject({ result: expect.any(String), exclusion: null });
  await runInDurableObject(room, (_, { storage }) =>
    storage.sql.exec("UPDATE rated_seats SET rating = 999"),
  );
  await evictDurableObject(room);
  expect(await storedResult(room)).toEqual(recorded);
  expect((await snapshot(room)).rated?.result).toEqual(finished.rated?.result);

  const socket = await connect(room, null);
  const saved = new Promise<void>((resolve) => {
    socket.addEventListener("message", ({ data }) => {
      if (JSON.parse(data as string).snapshot?.rated?.saved === true) resolve();
    });
  });
  await runAlarmLikeProduction(room);
  await saved;
  await evictDurableObject(room);
  expect((await snapshot(room)).rated?.saved).toBe(true);
  const match = await archived(roomId);
  expect(match).toMatchObject({ rated: 1, rating_exclusion: null });
  assert(match !== null);
  const changes = expected.map((change, seat) => ({
    account_id: seats[seat]?.playerId,
    rating_before: seats[seat]?.rating,
    rating_after: change?.rating,
    sigma_after: null,
    games: 1,
  }));
  expect((await history(match.id)).results).toEqual(changes);
  expect((await ratings(roomId)).results).toEqual(
    changes.map(({ account_id, rating_after, games }) => ({
      account_id,
      rating: rating_after,
      sigma: null,
      games,
    })),
  );
  expect(await entries(roomId)).toBe(0);
  expect(await entries("other-result-room")).toBe(1);

  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  await runInDurableObject(room, async (_, { storage }) => {
    storage.sql.exec("UPDATE match SET archived_at = NULL");
    await storage.setAlarm(Date.now());
  });
  await runAlarmLikeProduction(room);
  expect(await archived(roomId)).toEqual(match);
  expect((await history(match.id)).results).toEqual(changes);
  expect(await storedResult(room)).toEqual(recorded);
  expect(log).not.toHaveBeenCalled();
});

test("四人リバーシの競技順位から OpenSkill を計算し、退会後もほかの席を保存する", async () => {
  const roomId = "rated-result-skill";
  const { room, seats } = await start(roomId, fourReversi);
  await env.DB.prepare("DELETE FROM accounts WHERE id = ?").bind(seats[0]?.playerId).run();
  let current = await snapshot(room);
  while (current.outcome === null)
    current = unwrap(await room.resign({ playerId: pendingPlayer(current) }));
  const ranks = current.outcome.placements
    .toSorted((a, b) => a.seat - b.seat)
    .map(({ rank }) => rank);
  const expected = rateSkill(
    seats.map(({ rating: mu }) => ({ kind: "human", mu, sigma: 4, games: 0 })),
    ranks,
  );
  expect(current.rated?.result).toEqual({
    excluded: false,
    changes: expected.map((change) =>
      change === null ? null : { rating: publicSkillRating(change.mu), games: change.games },
    ),
  });
  await runAlarmLikeProduction(room);
  const match = await archived(roomId);
  assert(match !== null);
  expect(match.rating_exclusion).toBeNull();
  expect((await history(match.id)).results).toEqual(
    expected.map((change, seat) => ({
      account_id: seats[seat]?.playerId,
      rating_before: seats[seat]?.rating,
      rating_after: change?.mu,
      sigma_after: change?.sigma,
      games: 1,
    })),
  );
  expect((await ratings(roomId)).results).toEqual(
    expected.slice(1).map((change, seat) => ({
      account_id: seats[seat + 1]?.playerId,
      rating: change?.mu,
      sigma: change?.sigma,
      games: 1,
    })),
  );
  expect(await entries(roomId)).toBe(0);
});

test("D1 の batch が失敗すると印を残し、直ったあと同じ結果で保存する", async () => {
  const roomId = "rated-result-retry";
  const { room } = await start(roomId);
  await finish(room);
  const recorded = await storedResult(room);
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  await env.DB.exec("ALTER TABLE match_events RENAME TO unavailable_match_events");
  try {
    await runAlarmLikeProduction(room);
    expect(await archived(roomId)).toBeNull();
    expect(await entries(roomId)).toBe(2);
    expect(log).toHaveBeenCalledWith(
      expect.objectContaining({ event: "match_archive_failed", attempts: 1 }),
    );
  } finally {
    await env.DB.exec("ALTER TABLE unavailable_match_events RENAME TO match_events");
  }
  const retryAt = await readAlarm(room);
  expect(retryAt).toBe(Date.now() + 10_000);
  assert(retryAt !== null);
  vi.setSystemTime(retryAt);
  await runAlarmLikeProduction(room);
  expect(await archived(roomId)).toMatchObject({ rated: 1, rating_exclusion: null });
  expect(await entries(roomId)).toBe(0);
  expect(await storedResult(room)).toEqual(recorded);
});

test("控えがずれたときは対局だけを保存し、人数だけ記録する", async () => {
  const roomId = "rated-result-conflict";
  const { room, seats } = await start(roomId);
  await finish(room);
  await env.DB.prepare("INSERT INTO ratings VALUES (?, 'reversi', 1500, NULL, 3, 0)")
    .bind(seats[0]?.playerId)
    .run();
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  await runAlarmLikeProduction(room);
  const match = await archived(roomId);
  expect(match).toMatchObject({ rated: 1, rating_exclusion: "rating_conflict" });
  assert(match !== null);
  expect(log).toHaveBeenCalledExactlyOnceWith({
    event: "rating_conflict",
    matchId: match.id,
    conflicts: 1,
  });
  expect((await history(match.id)).results).toEqual([]);
  expect(await entries(roomId)).toBe(0);
  expect((await snapshot(room)).rated).toMatchObject({ saved: true, result: { excluded: true } });

  // D1 の応答が失われ、再試行前に控えのずれも解消された場合を再現する。
  await runInDurableObject(room, async (_, { storage }) => {
    storage.sql.exec("UPDATE match SET archived_at = NULL");
    storage.sql.exec("UPDATE rated SET exclusion = NULL");
    await storage.setAlarm(Date.now());
  });
  await env.DB.prepare("DELETE FROM ratings WHERE account_id = ?").bind(seats[0]?.playerId).run();
  await evictDurableObject(room);
  await runAlarmLikeProduction(room);
  expect(await archived(roomId)).toEqual(match);
  expect((await history(match.id)).results).toEqual([]);
  expect((await snapshot(room)).rated?.result).toEqual({ excluded: true });
});

test("ほかの対局の履歴に控えの次の局があれば、ずれとして対局を保存し、印を消す", async () => {
  const roomId = "rated-result-history";
  const { room, seats } = await start(roomId);
  await finish(room);
  // ratings は控えと同じ 0 局のまま、履歴にだけ 1 局目の行がある（手で戻した場合など）。
  await env.DB.prepare(
    "INSERT INTO rating_changes VALUES ('other-match', ?, 'reversi', 1, 1500, 1520, NULL, NULL, 0)",
  )
    .bind(seats[0]?.playerId)
    .run();
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  await runAlarmLikeProduction(room);
  const match = await archived(roomId);
  expect(match).toMatchObject({ rated: 1, rating_exclusion: "rating_conflict" });
  assert(match !== null);
  expect(log).toHaveBeenCalledExactlyOnceWith({
    event: "rating_conflict",
    matchId: match.id,
    conflicts: 1,
  });
  expect((await history(match.id)).results).toEqual([]);
  expect(await entries(roomId)).toBe(0);
});

test("終局時に控えが壊れていれば除外して対局だけを保存する", async () => {
  const roomId = "rated-result-error";
  const { room } = await start(roomId);
  await runInDurableObject(room, (_, { storage }) =>
    storage.sql.exec("UPDATE rated_seats SET games = -1 WHERE seat = 0"),
  );
  await evictDurableObject(room);
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  expect((await finish(room)).rated?.result).toEqual({ excluded: true });
  expect(await storedResult(room)).toEqual({ result: null, exclusion: "rating_error" });
  await runAlarmLikeProduction(room);
  const match = await archived(roomId);
  expect(match).toMatchObject({ rated: 1, rating_exclusion: "rating_error" });
  assert(match !== null);
  expect(log).toHaveBeenCalledExactlyOnceWith({
    event: "rating_error",
    matchId: match.id,
    gameId: "reversi",
  });
  expect((await history(match.id)).results).toEqual([]);
  expect(await entries(roomId)).toBe(0);
});

test("終局済みで計算されていない対局は起動時に補う", async () => {
  const roomId = "rated-result-recover";
  const { room } = await start(roomId);
  const finished = await finish(room);
  const recorded = await storedResult(room);
  await runInDurableObject(room, (_, { storage }) => {
    storage.sql.exec("UPDATE rated SET result = NULL");
    storage.sql.exec("UPDATE match SET ended_at = NULL, archive_retry_at = NULL");
  });
  await evictDurableObject(room);
  expect((await snapshot(room)).rated?.result).toEqual(finished.rated?.result);
  expect(await storedResult(room)).toEqual(recorded);
  await runAlarmLikeProduction(room);
  expect(await archived(roomId)).toMatchObject({ rated: 1, rating_exclusion: null });
  expect(await entries(roomId)).toBe(0);
});
