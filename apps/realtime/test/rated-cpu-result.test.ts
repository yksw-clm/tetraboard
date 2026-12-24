import { evictDurableObject, runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { publicEloRating, rateElo } from "@tetraboard/rating";
import type { GameRoomRpc } from "@tetraboard/realtime-api";
import { afterEach, assert, expect, test, vi } from "vitest";
import type { AnyGame } from "../src/games.ts";
import { readAlarm, runAlarmLikeProduction, runCpuAlarm } from "./alarm.ts";
import { connect, snapshot, unwrap } from "./rated-room-fixture.ts";

vi.hoisted(() => vi.resetModules());
const { ratedCpu } = vi.hoisted(() => ({
  ratedCpu: {
    tiers: [{ id: "test-tier", rating: 1600 }],
    choose: (): unknown => "move",
  },
}));

vi.mock("../src/games.ts", () => {
  const game: AnyGame = {
    id: "rated-test-cpu",
    rulesVersion: 1,
    seats: { min: 2, max: 2 },
    rating: "elo",
    defaultSettings: {},
    parseSettings: () => ({}),
    parseAction: (action) => action,
    initialState: () => 0,
    setup: () => [],
    apply: (_, event) => (event === "left" ? 1 : 2),
    pendingSeats: (state) => (state === 2 ? [] : [1]),
    decide: (_, seat, action) =>
      seat === 1 && action === "move"
        ? { ok: true, events: ["finished"] }
        : { ok: false, reason: "invalid_move" },
    forfeit: (state, seat, reason) =>
      state !== 0 || seat !== 0 ? [] : [reason === "resigned" ? "finished" : "left"],
    nextDeadline: () => null,
    onDeadline: () => [],
    outcome: (state) =>
      state === 2
        ? {
            placements: [
              { seat: 0, rank: 2 },
              { seat: 1, rank: 1 },
            ],
            detail: null,
          }
        : null,
    view: (state) => state,
    ratedCpu,
  };
  const broken = { ...game, id: "rated-test-deadline", nextDeadline: () => 1 };
  return { findGame: (id: string) => (id === game.id ? game : id === broken.id ? broken : null) };
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function start(roomId: string, gameId = "rated-test-cpu") {
  const now = Date.now() + 60_000;
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  vi.setSystemTime(now);
  const playerId = `${roomId}-player`;
  const room: DurableObjectStub & GameRoomRpc = exports.GameRoom.getByName(roomId);
  await env.DB.prepare("INSERT INTO rated_entries VALUES (?, ?, ?, ?)")
    .bind(playerId, gameId, roomId, Date.now())
    .run();
  unwrap(
    await room.createRated({
      roomId,
      gameId,
      settings: {},
      seats: [
        { kind: "human", playerId, rating: 1500, sigma: null, games: 0 },
        { kind: "cpu", tierId: "test-tier" },
      ],
    }),
  );
  await connect(room, playerId);
  const { startsAt } = await snapshot(room);
  assert(startsAt !== null);
  vi.setSystemTime(startsAt);
  await runAlarmLikeProduction(room);
  return { room, playerId, startsAt };
}

async function expectExcluded(roomId: string, reason: string) {
  const row = await env.DB.prepare(
    `SELECT rated, rating_exclusion,
      (SELECT COUNT(*) FROM rating_changes WHERE match_id = matches.id) AS changes,
      (SELECT COUNT(*) FROM rated_entries WHERE room_id = matches.room_id) AS entries
      FROM matches WHERE room_id = ?`,
  )
    .bind(roomId)
    .first();
  expect(row).toEqual({ rated: 1, rating_exclusion: reason, changes: 0, entries: 0 });
}

test.each(["null", "throws", "rejected", "async-null", "async-throws"] as const)(
  "CPU の失敗でレート戦を除外する (%s)",
  async (failure) => {
    const roomId = `rated-cpu-${failure}`;
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const choose = vi.spyOn(ratedCpu, "choose").mockImplementation(() => {
      if (failure === "throws") throw new Error("思考失敗");
      if (failure === "async-throws") return Promise.reject(new Error("思考失敗"));
      if (failure === "async-null") return Promise.resolve(null);
      return failure === "null" ? null : "bad";
    });
    const { room, playerId, startsAt } = await start(roomId);
    vi.setSystemTime(startsAt + 1000);
    await runAlarmLikeProduction(room);
    expect(choose).toHaveBeenCalledExactlyOnceWith(0, 1, "test-tier", expect.any(Function));
    expect(log).toHaveBeenCalledWith(expect.objectContaining({ event: "cpu_move_save_failed" }));
    expect(unwrap(await room.resign({ playerId })).rated?.result).toEqual({ excluded: true });
    await runAlarmLikeProduction(room);
    await expectExcluded(roomId, "cpu_error");
  },
);

test("期限の事後条件違反を記録し、あとから CPU が失敗しても理由を残す", async () => {
  const roomId = "rated-rules-error";
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(ratedCpu, "choose").mockReturnValue(null);
  const { room, playerId, startsAt } = await start(roomId, "rated-test-deadline");
  vi.setSystemTime(startsAt + 1000);
  await runAlarmLikeProduction(room);
  expect(log).toHaveBeenCalledWith(expect.objectContaining({ event: "deadline_left_over" }));
  expect(log).toHaveBeenCalledWith(expect.objectContaining({ event: "cpu_move_save_failed" }));
  expect(unwrap(await room.resign({ playerId })).rated?.result).toEqual({ excluded: true });
  await runAlarmLikeProduction(room);
  await expectExcluded(roomId, "rules_error");
});

test.each([500, 0])("人間が全員抜けたあとの CPU の手の間隔は %i ms", async (gap) => {
  const roomId = `rated-cpu-no-humans-${gap}`;
  const choose = vi.spyOn(ratedCpu, "choose");
  const { room, playerId, startsAt } = await start(roomId);
  expect(await readAlarm(room)).toBe(startsAt + 1);
  unwrap(await room.leave({ playerId }));
  if (gap === 0) {
    // レート戦の作成 API は既定値を使うため、早送り設定は保存行に入れる。
    await runInDurableObject(room, (_, { storage }) => {
      storage.sql.exec("UPDATE room SET cpu_move_delay_ms = 0 WHERE id = 1");
    });
    await evictDurableObject(room);
  }
  vi.setSystemTime(startsAt + 1);
  await runCpuAlarm(room, gap === 0 ? 0 : gap - 1);
  expect(choose).toHaveBeenCalledExactlyOnceWith(1, 1, "test-tier", expect.any(Function));
  const archived = await env.DB.prepare(
    "SELECT rated, rating_exclusion FROM matches WHERE room_id = ?",
  )
    .bind(roomId)
    .first();
  expect(archived).toEqual({ rated: 1, rating_exclusion: null });
  expect(await room.ratedEntryStatus({ accountId: playerId })).toBe("room_not_found");
});

test("CPU の段の基準レートで計算し、公開結果では CPU の席を空にする", async () => {
  const { room, startsAt } = await start("rated-cpu-public-result");
  vi.setSystemTime(startsAt + 1000);
  await runAlarmLikeProduction(room);
  const [human] = rateElo(
    [
      { kind: "human", rating: 1500, games: 0 },
      { kind: "cpu", rating: 1600 },
    ],
    [2, 1],
  );
  assert(human !== null);
  expect((await snapshot(room)).rated?.result).toEqual({
    excluded: false,
    changes: [{ rating: publicEloRating(human.rating), games: human.games }, null],
  });
});

test("Promise で返した CPU の手を指す", async () => {
  vi.spyOn(ratedCpu, "choose").mockImplementation(() => Promise.resolve("move"));
  const { room, startsAt } = await start("rated-cpu-async");
  vi.setSystemTime(startsAt + 1000);
  await runAlarmLikeProduction(room);
  expect((await snapshot(room)).rated?.result?.excluded).toBe(false);
});
