import { HEARTBEAT_TIMEOUT_MS } from "../room/presence.ts";

export function expireHeartbeats(
  ctx: DurableObjectState,
  sockets: ReadonlyMap<string, WebSocket>,
  now: number,
  expire: (id: string, ws: WebSocket) => void,
) {
  let next = Infinity;
  for (const [id, ws] of sockets) {
    const { acceptedAt } = ws.deserializeAttachment() as { acceptedAt: number };
    const last = ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? 0;
    const at = Math.max(acceptedAt, last) + HEARTBEAT_TIMEOUT_MS;
    if (at <= now || ws.readyState !== WebSocket.OPEN) {
      expire(id, ws);
    } else next = Math.min(next, at);
  }
  return next;
}
