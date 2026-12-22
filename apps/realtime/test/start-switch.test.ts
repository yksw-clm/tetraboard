import { evictDurableObject, runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import type { GameRoomRpc, RoomResult } from "@tetraboard/realtime-api";
import { reversi, type ReversiView } from "@tetraboard/reversi";
import { afterEach, assert, expect, test, vi } from "vitest";
import { START_SWITCH_NAME, StartSwitch } from "../src/start-switch.ts";
import { runAlarmLikeProduction, startReadyMatch } from "./alarm.ts";

const startSwitch = () => exports.StartSwitch.getByName(START_SWITCH_NAME);

afterEach(async () => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  await startSwitch().resume();
});

function unwrap<T>(result: RoomResult<T>): T {
  assert(result.ok, JSON.stringify(result));
  return result.value;
}

async function waitingRoom(roomId: string) {
  const room = exports.GameRoom.getByName(roomId);
  const rpc: GameRoomRpc = room;
  unwrap(await rpc.create({ roomId, name: "ルーム", gameId: reversi.id, hostId: "host" }));
  unwrap(await rpc.join({ playerId: "host" }));
  unwrap(await rpc.join({ playerId: "guest" }));
  return { room, rpc };
}

test("停止中は準備を付けられず、外すことはできる。再開後は対局を始められる", async () => {
  const { rpc } = await waitingRoom("start-switch-ready");
  unwrap(await rpc.ready({ playerId: "host", ready: true }));
  await startSwitch().pause(Date.now() + 60_000);
  expect(await rpc.ready({ playerId: "guest", ready: true })).toEqual({
    ok: false,
    error: { code: "match_start_paused" },
  });
  expect(unwrap(await rpc.ready({ playerId: "host", ready: false })).readySeats).toEqual([]);

  await startSwitch().resume();
  expect((await startReadyMatch(rpc, "host")).status).toBe("playing");
});

test("スイッチを読んでいる間に準備を外すと、準備は付かない", async () => {
  const { room } = await waitingRoom("start-switch-unready");
  await runInDurableObject(room, async (instance) => {
    const setting = instance.ready({ playerId: "host", ready: true });
    unwrap(await instance.ready({ playerId: "host", ready: false }));
    expect(unwrap(await setting).readySeats).toEqual([]);
  });
});

test("秒読み中に停止すると、開始の時刻に準備と秒読みを消して保存する", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const { room, rpc } = await waitingRoom("start-switch-countdown");
  unwrap(await rpc.ready({ playerId: "host", ready: true }));
  const { startsAt } = unwrap(await rpc.ready({ playerId: "guest", ready: true }));
  assert(startsAt !== null);
  await startSwitch().pause(startsAt + 60_000);
  await evictDurableObject(startSwitch());
  expect(await startSwitch().read()).toEqual({ pausedUntil: startsAt + 60_000 });

  vi.setSystemTime(startsAt);
  expect(await runAlarmLikeProduction(room)).toBe(true);
  const cancelled = { status: "waiting", readySeats: [], startsAt: null };
  expect(unwrap(await rpc.snapshot({ playerId: "host" }))).toMatchObject(cancelled);
  await evictDurableObject(room);
  expect(unwrap(await rpc.snapshot({ playerId: "host" }))).toMatchObject(cancelled);

  vi.setSystemTime(startsAt + 60_000);
  expect(await startSwitch().read()).toEqual({ pausedUntil: null });
  unwrap(await rpc.ready({ playerId: "host", ready: true }));
  const next = unwrap(await rpc.ready({ playerId: "guest", ready: true }));
  assert(next.startsAt !== null);
  vi.setSystemTime(next.startsAt);
  expect(await runAlarmLikeProduction(room)).toBe(true);
  expect(unwrap(await rpc.snapshot({ playerId: "host" })).status).toBe("playing");
});

test("停止中も進行中の対局は着手と終局ができ、記録を保存する", async () => {
  const roomId = "start-switch-archive";
  const { room, rpc } = await waitingRoom(roomId);
  const snapshot = await startReadyMatch(rpc, "host");
  await startSwitch().pause(Date.now() + 60_000);

  const [seat] = snapshot.pendingSeats;
  assert(seat !== undefined);
  const occupant = snapshot.seats[seat];
  assert(occupant?.kind === "human");
  const { playerId } = occupant;
  const own = unwrap(await rpc.snapshot({ playerId }));
  const [square] = (own.game as ReversiView).legalMoves;
  assert(square);
  const moved = unwrap(await rpc.act({ playerId, action: { type: "place", ...square } }));
  expect(moved.status).toBe("playing");
  const [nextSeat] = moved.pendingSeats;
  assert(nextSeat !== undefined);
  const next = moved.seats[nextSeat];
  assert(next?.kind === "human");
  expect(unwrap(await rpc.resign({ playerId: next.playerId })).status).toBe("finished");
  expect(await runAlarmLikeProduction(room)).toBe(true);
  const archived = await env.DB.prepare(
    "SELECT ended_at, events FROM matches JOIN match_events ON match_id = id WHERE room_id = ?",
  )
    .bind(roomId)
    .first();
  expect(archived).toMatchObject({ ended_at: expect.any(Number), events: expect.any(String) });
});

test("スイッチが読めなくても、準備と開始を通してエラーを記録する", async () => {
  const roomId = "start-switch-unavailable";
  const { rpc } = await waitingRoom(roomId);
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  await runInDurableObject(startSwitch(), () => {
    vi.spyOn(StartSwitch.prototype, "read").mockImplementation(() => {
      throw new Error("読み取りに失敗");
    });
  });
  expect((await startReadyMatch(rpc, "host")).status).toBe("playing");
  expect(log.mock.calls).toEqual([
    [{ event: "start_switch_unavailable", roomId, entry: "GameRoom.ready" }],
    [{ event: "start_switch_unavailable", roomId, entry: "GameRoom.ready" }],
    [{ event: "start_switch_unavailable", roomId, entry: "GameRoom.alarm" }],
  ]);
});
