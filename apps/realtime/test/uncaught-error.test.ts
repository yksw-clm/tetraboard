/// <reference types="vite/client" />
import { runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import type { GameRoomRpc } from "@tetraboard/realtime-api";
import { afterEach, expect, test, vi } from "vitest";
import worker from "../src/index.ts";
import { GameRoom } from "../src/room/game-room.ts";
// oxlint-disable-next-line import/default -- Vite の ?raw は文字列を default で返す。
import source from "../src/room/game-room.ts?raw";

afterEach(() => vi.restoreAllMocks());

const message = "a".repeat(300);

function watchError(entry: string) {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  return () =>
    expect(log).toHaveBeenCalledExactlyOnceWith({
      event: "uncaught_error",
      entry,
      error: { name: "Error", message, stack: expect.any(String) },
    });
}

function fail(): never {
  throw new Error(message + "末尾");
}

test("Alarm は項目を絞って記録し、失敗を投げ直す", async () => {
  const checkLog = watchError("GameRoom.alarm");
  const stub = exports.GameRoom.getByName("alarm-error");
  await runInDurableObject(stub, async (room, { storage }) => {
    vi.spyOn(storage, "deleteAlarm").mockImplementation(fail);
    await expect(room.alarm()).rejects.toHaveProperty("message", message);
  });
  checkLog();
});

test("RPC の呼び出し側に絞ったメッセージで失敗が届く", async () => {
  const checkLog = watchError("GameRoom.join");
  const stub: GameRoomRpc = exports.GameRoom.getByName("rpc-error");
  expect(
    await stub.create({ roomId: "rpc-error", name: "ルーム", gameId: "reversi", hostId: "host" }),
  ).toMatchObject({ ok: true });
  vi.spyOn(env.DB, "prepare").mockImplementation(fail);
  await expect(async () => {
    await stub.join({ playerId: "host" });
  }).rejects.toMatchObject({ message, remote: true });
  checkLog();
});

test("realtime の fetch は項目を絞って記録し、失敗を投げ直す", async () => {
  const checkLog = watchError("realtime.fetch");
  const bindings = { WS_RATE_LIMITER: { limit: async () => fail() } } as unknown as Env;
  await expect(
    worker.fetch(new Request("https://example.com/ws/rooms/test"), bindings),
  ).rejects.toHaveProperty("message", message);
  checkLog();
});

test("realtime の scheduled は項目を絞って記録し、失敗を投げ直す", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const bindings = { DB: { prepare: fail } } as unknown as Env;
  const controller: ScheduledController = { scheduledTime: 0, cron: "", noRetry() {} };
  await expect(worker.scheduled(controller, bindings)).rejects.toHaveProperty(
    "message",
    "Push cleanup failed",
  );
  // 片付けがすべて失敗しても、先の誤りを処理ごとの名前で残す（ADR 0157）。
  const error = { name: "Error", message, stack: expect.any(String) };
  expect(log.mock.calls).toEqual([
    [{ event: "push_cleanup_failed", entry: "cleanupPushSubscriptions" }],
    [{ event: "guest_cleanup_failed", entry: "cleanupGuests", error }],
    [{ event: "session_cleanup_failed", entry: "cleanupSessions", error }],
    [{ event: "notification_cleanup_failed", entry: "cleanupNotifications", error }],
    [
      {
        event: "uncaught_error",
        entry: "realtime.scheduled",
        error: { ...error, message: "Push cleanup failed" },
      },
    ],
  ]);
});

test("GameRoom の公開の入口は、どれも項目を絞る guard を通る", () => {
  // 入口を足したときに包み忘れると、捕まえていない例外が生のまま Workers Logs に残る（ADR 0089）。
  const entries = Object.getOwnPropertyNames(GameRoom.prototype).filter(
    (name) => name !== "constructor",
  );
  expect(entries.length).toBeGreaterThan(0);
  for (const name of entries) expect(source).toContain(`guard("GameRoom.${name}"`);
});
