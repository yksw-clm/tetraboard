import { expect, test } from "vitest";
import { checkHeartbeats } from "../src/room/presence.ts";
import { createRoom, joinRoom, leaveRoom, type RoomDecision } from "../src/room/room.ts";

function changedRoom(result: RoomDecision) {
  if (!result.ok || !result.value.change) throw new Error("ルームの変更がない");
  return result.value.change.room;
}

function socket(playerId: string | null, acceptedAt: number, readyState = WebSocket.OPEN) {
  return { readyState, deserializeAttachment: () => ({ playerId, acceptedAt }) } as WebSocket;
}

test("受け付け時刻と心拍の遅いほうを使い、席の人間の生きている接続だけを見る", () => {
  const now = 70_000;
  const created = changedRoom(
    createRoom(null, { name: "ルーム", roomId: "presence", gameId: "reversi", hostId: "host" }),
  );
  const host = changedRoom(joinRoom(created, { playerId: "host" }, 0));
  const joined = changedRoom(joinRoom(host, { playerId: "guest" }, 0));
  const room = changedRoom(leaveRoom(joined, "guest", { now, random: () => 0 }));
  const stale = socket("host", 10_000);
  const recent = socket("host", 30_000);
  const pinged = socket("host", 10_000);
  const closed = socket("host", 0);
  const sockets = [
    stale,
    recent,
    pinged,
    closed,
    socket("host", 0, WebSocket.CLOSED),
    socket("guest", 0),
    socket(null, 0),
  ];
  const stamps = new Map([
    [stale, 25_000],
    [recent, 20_000],
    [pinged, 35_000],
  ]);
  expect(
    checkHeartbeats(room, sockets, new WeakSet([closed]), (ws) => stamps.get(ws), now),
  ).toEqual({
    stale: [{ ws: stale, playerId: "host", lastSeen: 25_000 }],
    nextAt: 75_000,
  });
});
