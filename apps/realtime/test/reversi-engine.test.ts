import { evictDurableObject, runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { seededRandom } from "@tetraboard/game-core";
import { reversi, type ReversiView } from "@tetraboard/reversi";
import { engineTierIds } from "@tetraboard/reversi/rated-cpu";
import type { GameRoomRpc } from "@tetraboard/realtime-api";
import { afterEach, assert, expect, onTestFinished, test, vi } from "vitest";
import { findGame } from "../src/games.ts";
import { fakeEngine } from "../src/rated/fake-engine.ts";
import { decodeReversi, encodeReversi } from "../src/rated/reversi-engine.ts";
import { readAlarm, runAlarmLikeProduction, runCpuAlarm } from "./alarm.ts";
import { connect, snapshot, unwrap } from "./rated-room-fixture.ts";

const ctx = { now: 0, random: () => 0.75 };
const waiting = reversi.initialState(reversi.defaultSettings, 2);
const viewOf = (state: typeof waiting) => reversi.view(state, { kind: "spectator" });
const views: ReversiView[] = [];
const afterPass: ReversiView[] = [];
let state = reversi.setup(waiting, ctx).reduce(reversi.apply, waiting);
while (state.turn !== null) {
  const view = viewOf(state);
  views.push(view);
  const square = view.legalMoves[0];
  assert(square);
  const decision = reversi.decide(state, state.turn, { type: "place", ...square }, ctx);
  assert(decision.ok);
  const next = decision.events.reduce(reversi.apply, state);
  if (next.turn === state.turn) {
    assert(decision.events.some(({ type }) => type === "passed"));
    afterPass.push(viewOf(next));
  }
  state = next;
}
const initial = views[0]!;
const finished = viewOf(state);

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

test("盤、手番、合法手を送る形式に変換し、パス後も合法手を復元する", () => {
  expect(initial.black).toBe(1);
  expect(afterPass.length).toBeGreaterThan(0);
  for (const view of [initial, views[1]!, ...afterPass]) {
    assert(view.turn !== null);
    const encoded = encodeReversi(view, view.turn);
    assert(encoded);
    const expectedBoard = view.board
      .map((cell) => (cell === null ? "-" : cell === 1 ? "X" : "O"))
      .join("");
    expect(encoded.position).toEqual({
      start: `${expectedBoard} ${view.turn === 1 ? "X" : "O"}`,
      moves: [],
    });
    expect(encoded.position.start).toHaveLength(66);
    expect(encoded.legalMoves).toEqual(
      view.legalMoves.map(({ x, y }) => String.fromCharCode(97 + x) + (y + 1)),
    );
    expect(encoded.legalMoves.map((move) => decodeReversi(move, view))).toEqual(
      view.legalMoves.map((square) => ({ type: "place", ...square })),
    );
  }
  for (const move of ["a1", "D3", "i1", "d0", "d9", "d03", "d3\n", " d3", ""]) {
    expect(decodeReversi(move, initial)).toBeNull();
  }
  expect(encodeReversi(viewOf(waiting), 1)).toBeNull();
  expect(encodeReversi(initial, 0)).toBeNull();
  expect(encodeReversi(finished, 1)).toBeNull();
  expect(encodeReversi({ ...initial, legalMoves: [] }, 1)).toBeNull();
});

test("登録したリバーシが別 Worker に渡す段を選び、唯一の合法手はその場で返す", async () => {
  const choose = vi.spyOn(fakeEngine, "choose").mockImplementation(async ({ legalMoves }) => ({
    ok: true,
    move: legalMoves.at(-1)!,
  }));
  const cpu = findGame(reversi.id)?.ratedCpu;
  assert(cpu);
  for (const { id } of cpu.tiers.slice(0, 3)) {
    expect(cpu.choose(initial, 1, id, seededRandom(9))).toMatchObject({ type: "place" });
  }
  expect(choose).not.toHaveBeenCalled();

  const forced = views.find(({ legalMoves }) => legalMoves.length === 1);
  assert(forced && forced.turn !== null);
  for (const id of engineTierIds) {
    await expect(cpu.choose(forced, forced.turn, id, seededRandom(9))).resolves.toEqual({
      type: "place",
      ...forced.legalMoves[0],
    });
    for (const view of [viewOf(waiting), views[1]!, finished, { ...initial, legalMoves: [] }]) {
      await expect(cpu.choose(view, 1, id, seededRandom(9))).resolves.toBeNull();
    }
  }
  expect(choose).not.toHaveBeenCalled();

  for (const id of engineTierIds) {
    await expect(cpu.choose(initial, 1, id, seededRandom(9))).resolves.toEqual({
      type: "place",
      ...initial.legalMoves.at(-1),
    });
    expect(choose).toHaveBeenLastCalledWith(
      expect.objectContaining({
        game: reversi.id,
        tier: id,
        seat: 1,
        ...encodeReversi(initial, 1),
      }),
    );
  }
  expect(choose).toHaveBeenCalledTimes(4);
});

test.each([
  { tier: 7, failure: "なし" },
  { tier: 1, failure: "なし" },
  { tier: 7, failure: "例外" },
  { tier: 7, failure: "応答待ち" },
])("開始の数えでエンジンを起こす（段 $tier、$failure）", async ({ tier, failure }) => {
  const warm = vi.spyOn(fakeEngine, "warm");
  if (failure === "例外") {
    warm.mockImplementation(() => {
      throw new Error("warm RPC");
    });
  }
  if (failure === "応答待ち") {
    const pending = Promise.withResolvers<Awaited<ReturnType<typeof fakeEngine.warm>>>();
    warm.mockReturnValue(pending.promise);
    onTestFinished(() => pending.resolve({ ok: true }));
  }
  const roomId = `rated-reversi-warm-${tier}-${failure}`;
  const playerId = `${roomId}-player`;
  const tierId = `reversi-rated-${tier}-v1`;
  const room = exports.GameRoom.getByName(roomId);
  const now = Date.now() + 60_000;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
  await env.DB.prepare("INSERT INTO rated_entries VALUES (?, ?, ?, ?)")
    .bind(playerId, reversi.id, roomId, now)
    .run();
  unwrap(
    await room.createRated({
      roomId,
      gameId: reversi.id,
      settings: reversi.defaultSettings,
      seats: [
        { kind: "human", playerId, rating: 1500, sigma: null, games: 0 },
        { kind: "cpu", tierId },
      ],
    }),
  );
  expect((await snapshot(room)).startsAt).toBeNull();
  expect(warm).not.toHaveBeenCalled();

  const socket = await connect(room, playerId);
  const countingDown = await snapshot(room);
  let { startsAt } = countingDown;
  assert(startsAt !== null);
  expect(countingDown.status).toBe("waiting");
  expect(warm.mock.calls).toEqual(tier === 7 ? [[{ v: 1, game: reversi.id, tier: tierId }]] : []);
  if (tier === 7 && failure === "なし") {
    socket.close();
    await vi.waitFor(async () => assert((await snapshot(room)).startsAt === null));
    await connect(room, playerId);
    ({ startsAt } = await snapshot(room));
    assert(startsAt !== null);
  }
  vi.setSystemTime(startsAt);
  await runAlarmLikeProduction(room);
  expect((await snapshot(room)).status).toBe("playing");
  expect(warm).toHaveBeenCalledTimes(tier === 7 ? 1 : 0);
});

test("別 Worker が使えないときは代わりの CPU が着手を続け、レート戦を除外する", async () => {
  const bindings: { ENGINE_FAKE?: string } = env;
  const fake = bindings.ENGINE_FAKE;
  delete bindings.ENGINE_FAKE;
  onTestFinished(() => {
    if (fake !== undefined) bindings.ENGINE_FAKE = fake;
  });
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const roomId = "rated-reversi-substitute";
  const playerId = `${roomId}-player`;
  const room: DurableObjectStub & GameRoomRpc = exports.GameRoom.getByName(roomId);
  const now = Date.now() + 60_000;
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  vi.setSystemTime(now);
  await env.DB.prepare("INSERT INTO rated_entries VALUES (?, ?, ?, ?)")
    .bind(playerId, reversi.id, roomId, now)
    .run();
  unwrap(
    await room.createRated({
      roomId,
      gameId: reversi.id,
      settings: reversi.defaultSettings,
      seats: [
        { kind: "human", playerId, rating: 1500, sigma: null, games: 0 },
        { kind: "cpu", tierId: "reversi-rated-7-v1" },
      ],
    }),
  );
  // Alarm を回すテストでは CPU の着手間隔を早送りにする。
  await runInDurableObject(room, (_, { storage }) => {
    storage.sql.exec("UPDATE room SET cpu_move_delay_ms = 0 WHERE id = 1");
  });
  await evictDurableObject(room);
  await connect(room, playerId);
  const { startsAt } = await snapshot(room);
  assert(startsAt !== null);
  vi.setSystemTime(startsAt);
  await runAlarmLikeProduction(room);

  let cpuMoves = 0;
  let current = await snapshot(room);
  for (let turn = 0; turn < 60 && cpuMoves < 3 && current.status === "playing"; turn++) {
    const view = current.game as ReversiView;
    if (view.turn === 0) {
      const square = view.legalMoves[0];
      assert(square);
      current = unwrap(await room.act({ playerId, action: { type: "place", ...square } }));
    } else {
      const next = await readAlarm(room);
      assert(next !== null);
      vi.setSystemTime(Math.max(Date.now() + 1000, next));
      await runCpuAlarm(room, 0);
      current = await snapshot(room);
      const after = current.game as ReversiView;
      assert(after.moveCount > view.moveCount);
      cpuMoves += after.moveCount - view.moveCount;
    }
  }

  expect(cpuMoves).toBeGreaterThanOrEqual(3);
  expect(current.status).toBe("playing");
  expect(unwrap(await room.resign({ playerId })).rated?.result).toEqual({ excluded: true });
  await runAlarmLikeProduction(room);
  expect(log).toHaveBeenCalledWith(
    expect.objectContaining({
      event: "rated_cpu_substituted",
      gameId: reversi.id,
      seat: 1,
      code: "unavailable",
    }),
  );
  expect(
    await env.DB.prepare("SELECT rating_exclusion FROM matches WHERE room_id = ?")
      .bind(roomId)
      .first(),
  ).toEqual({ rating_exclusion: "cpu_error" });
});
