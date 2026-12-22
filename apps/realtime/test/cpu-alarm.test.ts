import { runDurableObjectAlarm } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import type { GameRoomRpc, RoomResult } from "@tetraboard/realtime-api";
import { afterEach, assert, expect, test, vi } from "vitest";
import type { AnyGame } from "../src/games.ts";
import { readAlarm, runAlarmLikeProduction, startReadyMatch } from "./alarm.ts";

vi.hoisted(() => vi.resetModules());
const { choose, nextDeadline } = vi.hoisted(() => ({
  choose: vi.fn<NonNullable<AnyGame["cpu"]>["choose"]>(() => "move"),
  nextDeadline: vi.fn<AnyGame["nextDeadline"]>(() => null),
}));

vi.mock("../src/games.ts", () => {
  const game: AnyGame = {
    id: "cpu-alarm",
    rulesVersion: 1,
    seats: { min: 2, max: 2 },
    rating: "elo",
    defaultSettings: {},
    parseSettings: () => null,
    parseAction: (action) => action,
    initialState: () => 0,
    setup: () => [],
    apply: (state, event) => (event === "timeout" ? event : Number(state) + 1),
    pendingSeats: (state) => (state === 4 ? [] : state === "timeout" ? [1] : [0]),
    decide: () => ({ ok: true, events: ["moved"] }),
    forfeit: () => [],
    nextDeadline: (state) => (state === "timeout" ? null : nextDeadline(state)),
    onDeadline: () => ["timeout"],
    outcome: (state) =>
      state === 4
        ? {
            placements: [
              { seat: 0, rank: 1 },
              { seat: 1, rank: 2 },
            ],
            detail: state,
          }
        : null,
    view: (state) => state,
    cpu: { levels: [1], choose },
  };
  return { findGame: (id: string) => (id === game.id ? game : null) };
});

afterEach(() => {
  vi.useRealTimers();
  choose.mockReset();
  nextDeadline.mockReset();
});

function unwrap<T>(result: RoomResult<T>): T {
  assert(result.ok, JSON.stringify(result));
  return result.value;
}

function freezeTime(): number {
  const start = Date.now() + 60_000;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(start);
  return start;
}

async function startRoom(roomId: string) {
  const playerId = "host";
  const room: DurableObjectStub & GameRoomRpc = exports.GameRoom.getByName(roomId);
  unwrap(
    await room.create({
      name: "ルーム",
      roomId,
      gameId: "cpu-alarm",
      hostId: playerId,
      cpuMoveDelayMs: 1000,
    }),
  );
  unwrap(await room.addCpu({ playerId, seat: 0, level: 1 }));
  unwrap(await room.join({ playerId, seat: 1 }));
  await startReadyMatch(room, playerId);
  // 対局開始時の一覧更新を先に済ませる。
  await runDurableObjectAlarm(room);
  return room;
}

test("同じ CPU の席が続けて手番になると、手ごとに 1 秒待って打つ", async () => {
  const start = freezeTime();
  const room = await startRoom("consecutive-cpu-turns");

  for (const moves of [1, 2, 3]) {
    const at = start + moves * 1000;
    expect(await readAlarm(room)).toBe(at);
    vi.setSystemTime(at);
    expect(await runAlarmLikeProduction(room)).toBe(true);
    expect(choose).toHaveBeenCalledTimes(moves);
    expect(unwrap(await room.record()).events).toEqual(
      Array.from({ length: moves }, () => "moved"),
    );
  }
});

test("CPU が考えている間に過ぎた時計の期限を、次の Alarm で処理する", async () => {
  const start = freezeTime();
  const deadline = start + 1500;
  nextDeadline.mockReturnValue(deadline);
  choose.mockImplementationOnce(() => {
    vi.setSystemTime(deadline + 1);
    return "move";
  });
  const room = await startRoom("deadline-during-cpu-turn");

  const at = start + 1000;
  expect(await readAlarm(room)).toBe(at);
  vi.setSystemTime(at);
  expect(await runAlarmLikeProduction(room)).toBe(true);
  expect(choose).toHaveBeenCalledOnce();
  expect(unwrap(await room.record()).events).toEqual([]);
  expect(await readAlarm(room)).toBe(at + 1);

  expect(await runAlarmLikeProduction(room)).toBe(true);
  expect(choose).toHaveBeenCalledOnce();
  expect(unwrap(await room.record()).events).toEqual(["timeout"]);
  expect(unwrap(await room.snapshot({ playerId: null }))).toMatchObject({ pendingSeats: [1] });
});
