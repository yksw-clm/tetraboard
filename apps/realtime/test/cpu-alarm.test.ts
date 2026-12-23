import { runInDurableObject } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import type { GameRoomRpc, RoomResult } from "@tetraboard/realtime-api";
import { afterEach, assert, expect, onTestFinished, test, vi } from "vitest";
import type { AnyGame } from "../src/games.ts";
import { readAlarm, runAlarmLikeProduction, runCpuAlarm, startReadyMatch } from "./alarm.ts";
import { countStorageWrites } from "./storage-writes.ts";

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
    decide: (_, __, ___, ctx) => ({ ok: true, events: [{ at: ctx.now }] }),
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
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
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
  return room;
}

async function nextAlarm(room: DurableObjectStub) {
  const at = await readAlarm(room);
  assert(at !== null);
  vi.setSystemTime(Math.max(Date.now(), at));
  return at;
}

test("すぐに考え始め、続く CPU の手は 1 秒空けて打つ", async () => {
  const start = freezeTime();
  const room = await startRoom("consecutive-cpu-turns");
  expect(await nextAlarm(room)).toBe(start + 1);
  await runCpuAlarm(room, 999);

  // 次の Alarm は前の手を配信した時刻に起きる。
  vi.setSystemTime(start + 1000);
  await runCpuAlarm(room, 1000);
  expect(choose).toHaveBeenCalledTimes(2);
  expect(unwrap(await room.record()).events).toEqual([{ at: start + 1000 }, { at: start + 2000 }]);
});

test("思考中に時計が 1200 ms 進む場合は、待たずに打つ", async () => {
  const start = freezeTime();
  const room = await startRoom("slow-cpu-turn");
  await nextAlarm(room);
  await runCpuAlarm(room, 999);
  vi.setSystemTime(start + 1000);
  choose.mockImplementationOnce(() => {
    vi.setSystemTime(start + 2200);
    return "move";
  });
  await runCpuAlarm(room, 0);
  expect(unwrap(await room.record()).events).toEqual([{ at: start + 1000 }, { at: start + 2200 }]);
});

test("思考中に時計が止まる場合は、次の Alarm の開始から 1 秒空ける", async () => {
  const start = freezeTime();
  const room = await startRoom("frozen-cpu-clock");
  await nextAlarm(room);
  await runCpuAlarm(room, 999);
  vi.setSystemTime(start + 1200);
  await runCpuAlarm(room, 1000);
  expect(unwrap(await room.record()).events).toEqual([{ at: start + 1000 }, { at: start + 2200 }]);
});

test("持ち時間が 800 ms の CPU は時間切れになる", async () => {
  const start = freezeTime();
  const deadline = start + 800;
  nextDeadline.mockReturnValue(deadline);
  const room = await startRoom("cpu-clock-800");
  await nextAlarm(room);
  await runCpuAlarm(room, 799);
  expect(unwrap(await room.record()).events).toEqual([]);
  vi.setSystemTime(deadline);
  await runCpuAlarm(room, 0);
  expect(unwrap(await room.record()).events).toEqual(["timeout"]);
});

test("持ち時間が 1100 ms の CPU は 1 秒で打てる", async () => {
  const start = freezeTime();
  nextDeadline.mockReturnValue(start + 1100);
  const room = await startRoom("cpu-clock-1100");
  await nextAlarm(room);
  await runCpuAlarm(room, 999);
  expect(unwrap(await room.record()).events).toEqual([{ at: start + 1000 }]);
});

test("CPU の 1 手でイベントを 1 行書き、次の Alarm を 1 回掛ける", async () => {
  const start = freezeTime();
  const room = await startRoom("cpu-move-writes");
  await nextAlarm(room);
  await runCpuAlarm(room, 999);
  vi.setSystemTime(start + 1000);
  const writes = await countStorageWrites(room, () => runCpuAlarm(room, 1000));
  expect(writes).toMatchObject({ sqlRows: 1, kvRows: 0, alarmSets: 1 });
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

  const at = await nextAlarm(room);
  await runCpuAlarm(room, 0);
  expect(choose).toHaveBeenCalledOnce();
  expect(unwrap(await room.record()).events).toEqual([]);
  expect(await readAlarm(room)).toBeGreaterThan(at);

  expect(await runAlarmLikeProduction(room)).toBe(true);
  expect(choose).toHaveBeenCalledOnce();
  expect(unwrap(await room.record()).events).toEqual(["timeout"]);
  expect(unwrap(await room.snapshot({ playerId: null }))).toMatchObject({ pendingSeats: [1] });
});

test("前の手の保存の確定を待ってから考え始める", async () => {
  const start = freezeTime();
  const room = await startRoom("flush-before-think");
  const order: string[] = [];
  await runInDurableObject(room, (_, state) => {
    const proto = Object.getPrototypeOf(state.storage) as DurableObjectStorage;
    const sync = vi.spyOn(proto, "sync").mockImplementation(async () => {
      order.push("sync");
      await Promise.resolve();
      order.push("synced");
    });
    onTestFinished(() => sync.mockRestore());
  });
  choose.mockImplementation(() => {
    order.push("choose");
    return "move";
  });
  await nextAlarm(room);
  await runCpuAlarm(room, 999);
  expect(order).toEqual(["sync", "synced", "choose"]);
  expect(unwrap(await room.record()).events).toEqual([{ at: start + 1000 }]);
});
