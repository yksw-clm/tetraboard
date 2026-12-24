import { evictDurableObject, runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { publicEloRating, rateElo } from "@tetraboard/rating";
import type { GameRoomRpc } from "@tetraboard/realtime-api";
import { afterEach, assert, expect, test, vi } from "vitest";
import type { AnyGame } from "../src/games.ts";
import { ENGINE_BUDGET_MS, EngineFailure } from "../src/rated/engine.ts";
import { SUBSTITUTE_RESERVE_MS } from "../src/room/game-room.ts";
import { readAlarm, runAlarmLikeProduction, runCpuAlarm } from "./alarm.ts";
import { connect, snapshot, unwrap } from "./rated-room-fixture.ts";

vi.hoisted(() => vi.resetModules());
const { cpu, ratedCpu, deadline } = vi.hoisted(() => ({
  cpu: { levels: [1, 2, 3], choose: (): unknown => "move" },
  deadline: { at: 0 },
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
  const substitute: AnyGame = {
    ...game,
    id: "rated-test-substitute",
    cpu,
    apply: (state, event) => (event === "moved" ? 3 : game.apply(state, event)),
    decide: (state, seat, action, ctx) =>
      state === 0 && seat === 1 && action === "move"
        ? { ok: true, events: ["moved"] }
        : game.decide(state, seat, action, ctx),
    forfeit: (state, seat, reason, ctx) =>
      seat === 0 && state !== 2 && reason === "resigned"
        ? ["finished"]
        : game.forfeit(state, seat, reason, ctx),
    nextDeadline: () => deadline.at,
    onDeadline: () => ["finished"],
  };
  const games = new Map(
    [game, broken, substitute].map((definition) => [definition.id, definition]),
  );
  return { findGame: (id: string) => games.get(id) ?? null };
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function start(roomId: string, gameId = "rated-test-cpu") {
  const now = Date.now() + 60_000;
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  vi.setSystemTime(now);
  deadline.at = now + 30_000;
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
    expect(choose).toHaveBeenCalledExactlyOnceWith(0, 1, "test-tier", expect.any(Function), {
      timeLimitMs: ENGINE_BUDGET_MS,
    });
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
  expect(choose).toHaveBeenCalledExactlyOnceWith(1, 1, "test-tier", expect.any(Function), {
    timeLimitMs: ENGINE_BUDGET_MS,
  });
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

test.each([
  { kind: "throws", code: "error" },
  { kind: "async-throws", code: "timeout", attempts: 2 },
  { kind: "null", code: "null" },
  { kind: "rejected", code: "rejected:rejected" },
])("レート戦の CPU が $kind のとき代わりの手で続ける", async ({ kind, code, attempts }) => {
  const roomId = `substitute-${kind}`;
  const choose = vi.spyOn(ratedCpu, "choose").mockImplementation(() => {
    if (kind === "throws") throw new Error("思考失敗");
    if (kind === "async-throws") return Promise.reject(new EngineFailure("timeout", 2));
    return kind === "null" ? null : "bad";
  });
  const substitute = vi.spyOn(cpu, "choose");
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const { room, startsAt } = await start(roomId, "rated-test-substitute");
  vi.setSystemTime(startsAt + 1000);
  await runAlarmLikeProduction(room);
  expect((await snapshot(room)).status).toBe("playing");
  expect(substitute).toHaveBeenCalledExactlyOnceWith(0, 1, 3, expect.any(Function));
  expect(log).toHaveBeenCalledWith({
    event: "rated_cpu_substituted",
    gameId: "rated-test-substitute",
    seat: 1,
    code,
    ...(attempts === undefined ? {} : { attempts }),
  });

  if (kind === "async-throws") await evictDurableObject(room);
  vi.setSystemTime(startsAt + 2000);
  await runCpuAlarm(room, 500);
  expect(choose).toHaveBeenCalledTimes(1);
  expect(substitute).toHaveBeenLastCalledWith(3, 1, 3, expect.any(Function));
  expect((await snapshot(room)).rated?.result).toEqual({ excluded: true });
  await expectExcluded(roomId, "cpu_error");
});

test("代わりの手にも失敗したら同じ局面で再試行せず期限切れになる", async () => {
  const roomId = "substitute-failed";
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const rated = vi.spyOn(ratedCpu, "choose").mockReturnValue(null);
  const normal = vi.spyOn(cpu, "choose").mockReturnValue(null);
  const { room, startsAt } = await start(roomId, "rated-test-substitute");
  vi.setSystemTime(startsAt + 1000);
  await runAlarmLikeProduction(room);
  expect(log).toHaveBeenCalledWith(expect.objectContaining({ event: "cpu_move_save_failed" }));
  expect(await readAlarm(room)).toBe(deadline.at);
  vi.setSystemTime(deadline.at);
  await runAlarmLikeProduction(room);
  expect(rated).toHaveBeenCalledTimes(1);
  expect(normal).toHaveBeenCalledTimes(1);
  await expectExcluded(roomId, "cpu_error");
});

test("期限が近いときは代わりの手の時間を引いて渡す", async () => {
  const choose = vi.spyOn(ratedCpu, "choose");
  const { room, startsAt } = await start("substitute-budget", "rated-test-substitute");
  vi.setSystemTime(startsAt + 1000);
  deadline.at = Date.now() + SUBSTITUTE_RESERVE_MS + 725;
  await runAlarmLikeProduction(room);
  expect(choose).toHaveBeenCalledExactlyOnceWith(0, 1, "test-tier", expect.any(Function), {
    timeLimitMs: 725,
  });
});

test("レート戦の CPU を待っている間の投了で返った手を捨てる", async () => {
  const pending = { choosing: false, release: false };
  vi.spyOn(ratedCpu, "choose").mockImplementation(async () => {
    pending.choosing = true;
    while (!pending.release) await scheduler.wait(1);
    return "bad";
  });
  const substitute = vi.spyOn(cpu, "choose");
  const { room, playerId, startsAt } = await start("substitute-resign", "rated-test-substitute");
  vi.setSystemTime(startsAt + 1000);
  const alarm = runAlarmLikeProduction(room);
  while (!pending.choosing) await scheduler.wait(1);
  const resigned = await room.resign({ playerId }).finally(() => {
    pending.release = true;
  });
  await alarm;
  expect(substitute).not.toHaveBeenCalled();
  expect((await snapshot(room)).game).toEqual(unwrap(resigned).game);
  expect((await snapshot(room)).rated?.result?.excluded).toBe(false);
});
