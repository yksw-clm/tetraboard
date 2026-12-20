import type { PlayerId } from "@tetraboard/realtime-api";
import type { RoomAttachment } from "./socket.ts";
import { activeSeatOf, type LoadedRoom } from "./room.ts";

/**
 * つながっている人間を数える、ただ 1 つの場所（ADR 0039 決定 5）。
 *
 * 数えるのは、退室していない席の人間で、生きている接続を持つ人。脱落していても数え、
 * 観戦者・退室した人・CPU は数えない。生きている接続は、OPEN で、閉じた通知
 * （`closed`）を受けていないもの。接続の生死の条件（心拍など）を足すときも、ここに足す。
 */
export function connectedHumans(
  room: LoadedRoom,
  sockets: Iterable<WebSocket>,
  closed: WeakSet<WebSocket>,
): ReadonlySet<PlayerId> {
  const humans = new Set<PlayerId>();
  for (const ws of sockets) {
    if (ws.readyState !== WebSocket.OPEN || closed.has(ws)) continue;
    const { playerId } = ws.deserializeAttachment() as RoomAttachment;
    if (playerId !== null && activeSeatOf(room, playerId) !== null) humans.add(playerId);
  }
  return humans;
}
