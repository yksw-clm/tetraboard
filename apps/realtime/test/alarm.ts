import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";

import type { GameRoomRpc, RoomSnapshot } from "@tetraboard/realtime-api";
import { assert, vi } from "vitest";
import { COUNTDOWN_MS } from "../src/room/room.ts";

export function readAlarm(stub: DurableObjectStub): Promise<number | null> {
  return runInDurableObject(stub, (_, { storage }) => storage.getAlarm());
}

export async function runAlarmLikeProduction(stub: DurableObjectStub): Promise<boolean> {
  const before = await readAlarm(stub);
  if (before === null) return false;

  const due = before <= Date.now();
  await runDurableObjectAlarm(stub);
  // 本番の workerd (actor-sqlite) は同じ時刻の setAlarm を無視し、次の Alarm は鳴らない。
  // runDurableObjectAlarm は先に Alarm を消すため、この挙動をここで再現する。
  // 時刻より前に鳴らしたとき（本番では起きない）は、同じ時刻を入れ直せば残る扱いにする。
  if (!due) return true;
  await runInDurableObject(stub, async (_, { storage }) => {
    if ((await storage.getAlarm()) === before) await storage.deleteAlarm();
  });
  return true;
}

/**
 * Alarm 内の待ちを進める。Date は待つ前の時刻に戻して Workers の時計を再現する。
 * 待ちは setTimeout を数えて確かめる。同じ isolate のほかの Durable Object の Alarm が
 * 実時間で鳴ると、その待ちも数えてしまうので、前のテストのルームの Alarm は先の時刻に置く。
 */
export async function runCpuAlarm(stub: DurableObjectStub, waitMs: number): Promise<void> {
  const setTimer = setTimeout;
  const waits: number[] = [];
  const timer = vi
    .spyOn(globalThis, "setTimeout")
    .mockImplementation((callback, delay, ...args) => {
      const result = setTimer(callback, delay, ...args);
      const waited = delay ?? 0;
      waits.push(waited);
      // タイマーの継続処理は Alarm と同じ Durable Object の文脈で動かす。
      queueMicrotask(() => {
        const now = Date.now();
        vi.advanceTimersByTime(waited);
        vi.setSystemTime(now);
      });
      return result;
    });
  try {
    assert(await runAlarmLikeProduction(stub));
    // 待たないときは setTimeout を呼ばない。
    const expected = waitMs === 0 ? [] : [waitMs];
    assert(
      JSON.stringify(waits) === JSON.stringify(expected),
      `Alarm 内で [${expected.join(", ")}] ms 待つはずが [${waits.join(", ")}] ms 待った`,
    );
  } finally {
    timer.mockRestore();
  }
}

/** 既存の時計のテストでも、呼び出した時刻を開始時刻にできるようにする。 */
export async function startReadyMatch(
  room: GameRoomRpc,
  playerId: string,
  prepare?: () => Promise<void>,
): Promise<RoomSnapshot> {
  const now = Date.now();
  const wasFake = vi.isFakeTimers();
  if (!wasFake) vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now - COUNTDOWN_MS);
  try {
    if (prepare) await prepare();
    else {
      const current = await room.snapshot({ playerId });
      assert(current.ok);
      for (const occupant of current.value.seats) {
        if (occupant?.kind === "human") {
          const result = await room.ready({ playerId: occupant.playerId, ready: true });
          assert(result.ok, JSON.stringify(result));
        }
      }
    }
    vi.setSystemTime(now);
    await runAlarmLikeProduction(room as unknown as DurableObjectStub);
    const result = await room.snapshot({ playerId });
    assert(result.ok, JSON.stringify(result));
    assert(result.value.status === "playing");
    return result.value;
  } finally {
    if (!wasFake) vi.useRealTimers();
    else vi.setSystemTime(now);
  }
}
