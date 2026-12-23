import { evictDurableObject, runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import type { CreateTournamentRoomInput, GameRoomRpc } from "@tetraboard/realtime-api";
import { afterEach, assert, expect, test, vi } from "vitest";
import { setRoomRandomForTest } from "../src/room/random.ts";
import { tournamentGames } from "../src/tournament/games.ts";
import { tournamentPoints } from "../src/tournament/points.ts";
import { runAlarmLikeProduction } from "./alarm.ts";
import { connect, pendingPlayer, snapshot, unwrap } from "./rated-room-fixture.ts";

const human = (playerId: string) => ({ kind: "human", playerId }) as const;
const cpu = { kind: "cpu" } as const;
type Room = DurableObjectStub & GameRoomRpc;

afterEach(() => {
  setRoomRandomForTest();
  vi.useRealTimers();
});

async function start(number: number, gameId: string, seats: CreateTournamentRoomInput["seats"]) {
  const now = Date.now() + 60_000;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
  const tournamentId = `points-${number}`;
  const roomId = `${tournamentId}-room`;
  const endsAt = now + 120_000;
  const settings = { timeControl: { mainMs: 1000, byoyomiMs: 0 } };
  await env.DB.prepare(`
    INSERT INTO tournaments (id, number, game_id, kind, starts_at, ends_at, settings, created_at)
    VALUES (?, ?, ?, 'special', ?, ?, ?, ?)
  `)
    .bind(tournamentId, number, gameId, now, endsAt, JSON.stringify(settings), now)
    .run();
  const room: Room = exports.GameRoom.getByName(roomId);
  unwrap(
    await room.createTournament({
      roomId,
      tournamentId,
      gameId,
      settings,
      endsAt,
      cpuLevel: 1,
      seats,
    }),
  );
  expect(await room.tournamentRoomStatus({ tournamentId })).toBe("pending");
  expect(await room.tournamentRoomStatus({ tournamentId: "another-tournament" })).toBe("none");
  for (const seat of seats) {
    if (seat.kind === "human") await connect(room, seat.playerId);
  }
  vi.setSystemTime(now + 5000);
  await runAlarmLikeProduction(room);
  expect((await snapshot(room)).status).toBe("playing");
  expect(await room.tournamentRoomStatus({ tournamentId })).toBe("playing");
  return { room, roomId, tournamentId, now };
}

async function points(tournamentId: string) {
  const { results } = await env.DB.prepare(`
    SELECT tp.account_id, tp.rank, tp.units, tp.knockouts, mp.rank AS player_rank, mp.knockouts AS player_knockouts
    FROM tournament_points tp
    LEFT JOIN match_players mp ON mp.match_id = tp.match_id AND mp.account_id = tp.account_id
    WHERE tp.tournament_id = ? ORDER BY tp.rank
  `)
    .bind(tournamentId)
    .all();
  return results;
}

async function savedMatch(roomId: string) {
  return env.DB.prepare("SELECT id, tournament_id, rated FROM matches WHERE room_id = ?")
    .bind(roomId)
    .first<{ id: string; tournament_id: string; rated: number }>();
}

test("四人将棋は人間の 2 席だけに点と撃破を書き、レートを動かさない", async () => {
  setRoomRandomForTest(() => 0.999); // 席 0 を先手にする。
  const { room, roomId, tournamentId, now } = await start(601, "four-shogi", [
    human("a"),
    human("b"),
    cpu,
    cpu,
  ]);
  expect(
    await env.DB.prepare(`
    SELECT room_id, listed FROM open_rooms WHERE tournament_id = ? AND status = 'playing'
  `)
      .bind(tournamentId)
      .first(),
  ).toEqual({ room_id: roomId, listed: 0 });

  unwrap(await room.resign({ playerId: "a" }));
  unwrap(await room.leave({ playerId: "b" }));
  // 次の CPU の手番を時間切れにして終局する。
  vi.setSystemTime(now + 6000);
  await runAlarmLikeProduction(room);
  expect((await snapshot(room)).tournament?.saved).toBe(true);

  const match = await savedMatch(roomId);
  assert(match !== null);
  expect(match).toMatchObject({ tournament_id: tournamentId, rated: 0 });
  expect(await points(tournamentId)).toEqual([
    { account_id: "b", rank: 3, units: 24, knockouts: 0, player_rank: 3, player_knockouts: 0 },
    { account_id: "a", rank: 4, units: 0, knockouts: 0, player_rank: 4, player_knockouts: 0 },
  ]);
  const [changes, ratings] = await env.DB.batch([
    env.DB.prepare("SELECT * FROM rating_changes WHERE match_id = ?").bind(match.id),
    env.DB.prepare("SELECT * FROM ratings WHERE account_id IN ('a', 'b')"),
  ]);
  expect(changes?.results).toEqual([]);
  expect(ratings?.results).toEqual([]);
});

async function finishReversi(room: Room) {
  for (let i = 0; i < 3; i++) {
    unwrap(await room.resign({ playerId: pendingPlayer(await snapshot(room)) }));
  }
  expect((await snapshot(room)).status).toBe("finished");
}

test("四人リバーシの点を保存し、D1 の失敗と保存済みの batch の再試行でも重複しない", async () => {
  const { room, roomId, tournamentId, now } = await start(
    602,
    "four-reversi",
    ["a", "b", "c", "d"].map(human),
  );
  const fourth = pendingPlayer(await snapshot(room));
  await finishReversi(room);
  expect(await room.tournamentRoomStatus({ tournamentId })).toBe("finishing");
  const pending = () =>
    runInDurableObject(room, (_, { storage }) => ({
      points: storage.sql.exec("SELECT points FROM tournament").one().points,
      ...storage.sql
        .exec<{ archive_attempts: number; archive_retry_at: number }>(
          "SELECT archive_attempts, archive_retry_at FROM match",
        )
        .one(),
    }));
  const before = await pending();
  expect(JSON.parse(String(before.points))).toHaveLength(4);
  await env.DB.exec("ALTER TABLE match_events RENAME TO unavailable_events");
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    await runAlarmLikeProduction(room);
    expect(await pending()).toMatchObject({ points: before.points, archive_attempts: 1 });
    expect(await savedMatch(roomId)).toBeNull();
    expect(await points(tournamentId)).toEqual([]);
  } finally {
    log.mockRestore();
    await env.DB.exec("ALTER TABLE unavailable_events RENAME TO match_events");
  }

  await evictDurableObject(room);
  vi.setSystemTime(now + 15_000);
  await runAlarmLikeProduction(room);
  expect((await snapshot(room)).tournament?.saved).toBe(true);
  expect(await room.tournamentRoomStatus({ tournamentId })).toBe("saved");
  const rows = await points(tournamentId);
  expect(rows[3]?.account_id).toBe(fourth);
  expect(rows).toEqual(
    [60, 36, 24, 0].map((units, i) => ({
      account_id: expect.any(String),
      rank: i + 1,
      units,
      knockouts: null,
      player_rank: i + 1,
      player_knockouts: null,
    })),
  );

  // D1 に届いたあと応答が失われ、保存済みの時刻を書けなかったときと同じ状態にする。
  await runInDurableObject(room, async (_, { storage }) => {
    storage.sql.exec("UPDATE match SET archived_at = NULL, archive_retry_at = ?", Date.now());
    await storage.setAlarm(Date.now());
  });
  await evictDurableObject(room);
  await runAlarmLikeProduction(room);
  expect((await snapshot(room)).tournament?.saved).toBe(true);
  expect((await pending()).points).toBe(before.points);
  expect(await points(tournamentId)).toEqual(rows);
});

test("点の列が空の終局済みルームは保存時に点を計算する", async () => {
  const { room, tournamentId } = await start(604, "four-reversi", ["a", "b", "c", "d"].map(human));
  await finishReversi(room);
  await runInDurableObject(room, (_, { storage }) => {
    storage.sql.exec("UPDATE tournament SET points = NULL");
  });
  await evictDurableObject(room);
  await runAlarmLikeProduction(room);
  expect((await snapshot(room)).tournament?.saved).toBe(true);
  expect((await points(tournamentId)).map(({ units }) => units)).toEqual([60, 36, 24, 0]);
});

test("確定のあとに保存した局は棋譜だけが入る", async () => {
  const { room, roomId, tournamentId, now } = await start(
    603,
    "four-reversi",
    ["a", "b", "c", "d"].map(human),
  );
  await finishReversi(room);
  await env.DB.prepare("UPDATE tournaments SET finalized_at = ? WHERE id = ?")
    .bind(now + 5000, tournamentId)
    .run();
  await runAlarmLikeProduction(room);
  expect(await savedMatch(roomId)).toMatchObject({ tournament_id: tournamentId, rated: 0 });
  expect(await points(tournamentId)).toEqual([]);
});

test("四人将棋の同着は点を分け、詰みと合法手なしは抜けた理由にしない", () => {
  const players = ["a", "b", "c", "d"].map(human);
  const placements = [
    { seat: 0, rank: 1 },
    { seat: 1, rank: 1 },
    { seat: 2, rank: 3 },
    { seat: 3, rank: 3 },
  ];
  const detail = {
    eliminations: [
      { seat: 2, reason: "checkmate" },
      { seat: 3, reason: "no_legal_actions" },
    ],
  };
  expect(tournamentPoints("tied", "four-shogi", players, { placements, detail })).toEqual([
    { seat: 0, accountId: "a", rank: 1, units: 48 },
    { seat: 1, accountId: "b", rank: 1, units: 48 },
    { seat: 2, accountId: "c", rank: 3, units: 18 },
    { seat: 3, accountId: "d", rank: 3, units: 18 },
  ]);
});

test("引き分けは 4 人で点を等しく分ける", () => {
  const players = ["a", "b", "c", "d"].map(human);
  const placements = [0, 1, 2, 3].map((seat) => ({ seat, rank: 1 }));
  expect(
    tournamentPoints("draw", "four-shogi", players, { placements, detail: { eliminations: [] } }),
  ).toEqual(
    ["a", "b", "c", "d"].map((accountId, seat) => ({ seat, accountId, rank: 1, units: 33 })),
  );
});

test.each([
  { eliminations: {} },
  { eliminations: [{ seat: -1, reason: "resigned" }] },
  { eliminations: [{ seat: 0, reason: "checkmate" }] },
  { eliminations: [{ seat: 0, reason: "unknown" }] },
])("四人リバーシの脱落の形が合わなければ断る（%j）", (detail) => {
  expect(() => tournamentGames.get("four-reversi")!.forfeits(detail)).toThrow(/脱落/);
});
