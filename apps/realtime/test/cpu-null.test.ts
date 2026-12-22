import { runInDurableObject } from "cloudflare:test";
import { runAlarmLikeProduction, startReadyMatch } from "./alarm.ts";
import { exports } from "cloudflare:workers";
import type { GameRoomRpc, RoomResult } from "@tetraboard/realtime-api";
import { afterEach, assert, expect, test, vi } from "vitest";
import type { AnyGame } from "../src/games.ts";

vi.hoisted(() => vi.resetModules());
const { choose } = vi.hoisted(() => ({
  choose: vi.fn<NonNullable<AnyGame["cpu"]>["choose"]>(() => null),
}));

vi.mock("../src/games.ts", () => {
  const game: AnyGame = {
    id: "null-cpu",
    rulesVersion: 1,
    seats: { min: 2, max: 2 },
    rating: "elo",
    defaultSettings: {},
    parseSettings: () => null,
    parseAction: (action) => action,
    initialState: () => 0,
    setup: () => [],
    apply: (state) => Number(state) + 1,
    pendingSeats: () => [0, 1],
    decide: () => ({ ok: true, events: ["moved"] }),
    forfeit: () => [],
    nextDeadline: () => null,
    onDeadline: () => [],
    outcome: () => null,
    view: (state) => state,
    cpu: { levels: [{ depth: 1 }], choose },
  };
  const { cpu: _, ...withoutCpu } = game;
  return {
    findGame: (id: string) =>
      id === game.id ? game : id === "without-cpu" ? { ...withoutCpu, id } : null,
  };
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function unwrap<T>(result: RoomResult<T>): T {
  assert(result.ok, JSON.stringify(result));
  return result.value;
}

test("CPU がないゲームでは CPU を座らせられない", async () => {
  const roomId = "cpu-unavailable";
  const room: DurableObjectStub & GameRoomRpc = exports.GameRoom.getByName(roomId);
  const playerId = "host";
  unwrap(await room.create({ name: "ルーム", roomId, gameId: "without-cpu", hostId: playerId }));
  expect(await room.addCpu({ playerId, level: 1 })).toEqual({
    ok: false,
    error: { code: "cpu_unavailable" },
  });
});

test("CPU が null を返した版では再実行せず、局面が変わると再開する", async () => {
  const now = Date.now() + 60_000;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const roomId = "null-cpu";
  const playerId = "host";
  const room: DurableObjectStub & GameRoomRpc = exports.GameRoom.getByName(roomId);
  unwrap(
    await room.create({
      name: "ルーム",
      roomId,
      gameId: "null-cpu",
      hostId: playerId,
      cpuMoveDelayMs: 0,
    }),
  );
  const level = { depth: 1 };
  unwrap(await room.addCpu({ playerId, level }));
  unwrap(await room.join({ playerId }));
  await startReadyMatch(room, playerId);
  const record = unwrap(await room.record());

  expect(await runAlarmLikeProduction(room)).toBe(true);
  expect(choose).toHaveBeenCalledExactlyOnceWith(0, 0, level, expect.any(Function));
  expect(log).toHaveBeenCalledOnce();
  expect(unwrap(await room.record())).toEqual(record);
  expect(await runInDurableObject(room, (_, { storage }) => storage.getAlarm())).toBe(now + 60_000);
  expect(await runAlarmLikeProduction(room)).toBe(true);
  expect(choose).toHaveBeenCalledOnce();

  unwrap(await room.act({ playerId, action: "move" }));
  expect(await runAlarmLikeProduction(room)).toBe(true);
  expect(choose).toHaveBeenCalledTimes(2);
  expect(choose).toHaveBeenLastCalledWith(1, 0, level, expect.any(Function));
  expect(await runAlarmLikeProduction(room)).toBe(true);
  expect(choose).toHaveBeenCalledTimes(2);
});
