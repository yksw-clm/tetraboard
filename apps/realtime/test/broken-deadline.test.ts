import { runInDurableObject } from "cloudflare:test";
import { runAlarmLikeProduction, startReadyMatch } from "./alarm.ts";
import { exports } from "cloudflare:workers";
import type { GameRoomRpc, RoomResult } from "@tetraboard/realtime-api";
import { afterEach, assert, expect, test, vi } from "vitest";
import type { AnyGame } from "../src/games.ts";

vi.hoisted(() => vi.resetModules());

vi.mock("../src/games.ts", () => {
  // 期限がいつも過ぎていて、onDeadline が出来事を返さない（事後条件に反する）ゲーム。
  // 偶数の状態では CPU の席 0、奇数の状態では人間の席 1 の手番。
  const game: AnyGame = {
    id: "broken-deadline",
    rulesVersion: 1,
    seats: { min: 2, max: 2 },
    rating: "elo",
    defaultSettings: {},
    parseSettings: () => null,
    parseAction: (action) => action,
    initialState: () => 0,
    setup: () => [],
    apply: (state) => Number(state) + 1,
    pendingSeats: (state) => [Number(state) % 2],
    decide: () => ({ ok: true, events: ["moved"] }),
    forfeit: () => [],
    nextDeadline: () => 1,
    onDeadline: () => [],
    outcome: () => null,
    view: (state) => state,
    cpu: { levels: [1], choose: () => "move" },
  };
  return { findGame: (id: string) => (id === game.id ? game : null) };
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function unwrap<T>(result: RoomResult<T>): T {
  assert(result.ok, JSON.stringify(result));
  return result.value;
}

test("事後条件に反した期限は外し、CPU の手番とほかの Alarm を続ける", async () => {
  const now = Date.now() + 60_000;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const roomId = "broken-deadline";
  const playerId = "host";
  const room: DurableObjectStub & GameRoomRpc = exports.GameRoom.getByName(roomId);
  unwrap(
    await room.create({
      name: "ルーム",
      roomId,
      gameId: roomId,
      hostId: playerId,
      cpuMoveDelayMs: 0,
    }),
  );
  unwrap(await room.addCpu({ playerId, level: 1 }));
  unwrap(await room.join({ playerId }));
  await startReadyMatch(room, playerId);

  expect(await runAlarmLikeProduction(room)).toBe(true);
  expect(log).toHaveBeenCalledExactlyOnceWith({
    event: "deadline_left_over",
    gameId: roomId,
    deadline: 1,
  });
  // 外した期限で止まらず、CPU が打って人間の手番に移る。
  expect(unwrap(await room.record()).events).toHaveLength(1);
  // 過ぎた時刻で Alarm が起き続けない。
  const alarm = await runInDurableObject(room, (_, { storage }) => storage.getAlarm());
  expect(alarm === null || alarm > now).toBe(true);
});
