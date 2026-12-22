import type { PlayerId } from "@tetraboard/realtime-api";
import type { RoomAttachment } from "./socket.ts";
import { activeSeatOf, type LoadedRoom } from "./room.ts";

/**
 * つながっている人間を数える、ただ 1 つの場所（ADR 0039 決定 5）。
 *
 * 数えるのは、退室していない席の人間で、生きている接続を持つ人。脱落していても数え、
 * 観戦者・退室した人・CPU は数えない。生きている接続は、OPEN で、閉じた通知
 * （`closed`）を受けていないもの。心拍の切れた接続は見回りで閉じる（ADR 0044）。
 */
export function connectedHumans(
  room: LoadedRoom,
  sockets: Iterable<WebSocket>,
  closed: WeakSet<WebSocket>,
): ReadonlySet<PlayerId> {
  return new Set(humanSockets(room, sockets, closed).map(({ playerId }) => playerId));
}

function humanSockets(room: LoadedRoom, sockets: Iterable<WebSocket>, closed: WeakSet<WebSocket>) {
  const humans: { ws: WebSocket; playerId: PlayerId; acceptedAt: number }[] = [];
  for (const ws of sockets) {
    if (ws.readyState !== WebSocket.OPEN || closed.has(ws)) continue;
    const { playerId, acceptedAt } = ws.deserializeAttachment() as RoomAttachment;
    if (playerId !== null && activeSeatOf(room, playerId) !== null)
      humans.push({ ws, playerId, acceptedAt });
  }
  return humans;
}

export const HEARTBEAT_TIMEOUT_MS = 45_000;

/** 席の人間の古い接続と、まだ生きている接続の次の見回り時刻を返す。 */
export function checkHeartbeats(
  room: LoadedRoom,
  sockets: Iterable<WebSocket>,
  closed: WeakSet<WebSocket>,
  timestamp: (ws: WebSocket) => number | undefined,
  now: number,
) {
  const stale: { ws: WebSocket; playerId: PlayerId; lastSeen: number }[] = [];
  let nextAt: number | null = null;
  for (const { ws, playerId, acceptedAt } of humanSockets(room, sockets, closed)) {
    const lastSeen = Math.max(acceptedAt, timestamp(ws) ?? 0);
    const expiresAt = lastSeen + HEARTBEAT_TIMEOUT_MS;
    if (expiresAt <= now) stale.push({ ws, playerId, lastSeen });
    else nextAt = Math.min(nextAt ?? expiresAt, expiresAt);
  }
  return { stale, nextAt };
}
