import type { ClientMessage, PlayerId, ServerMessage } from "@tetraboard/realtime-api";

export interface RoomAttachment {
  readonly playerId: PlayerId | null;
  readonly acceptedAt: number;
  readonly session?: string;
  /** ログインしていない接続だけが持つ、接続元のまとまりを縮めた値（ADR 0117 決定 4）。 */
  readonly source?: string;
}

export function parseClientMessage(message: string | ArrayBuffer): {
  readonly requestId: string | null;
  readonly input?: ClientMessage;
} {
  let value: unknown;
  if (typeof message === "string") {
    try {
      value = JSON.parse(message);
    } catch {
      return { requestId: null };
    }
  }

  if (value === null || typeof value !== "object" || !("requestId" in value)) {
    return { requestId: null };
  }
  const { requestId } = value;
  if (typeof requestId !== "string") return { requestId: null };
  if (!("type" in value)) return { requestId };

  const { type } = value;
  switch (type) {
    case "join":
      if (!("seat" in value)) return { requestId, input: { type, requestId } };
      if (typeof value.seat === "number") {
        return { requestId, input: { type, requestId, seat: value.seat } };
      }
      break;
    case "updateSettings":
      if ("name" in value && typeof value.name === "string" && "settings" in value) {
        return {
          requestId,
          input: { type, requestId, name: value.name, settings: value.settings },
        };
      }
      break;
    case "addCpu":
      if ("level" in value) {
        if (!("seat" in value))
          return { requestId, input: { type, requestId, level: value.level } };
        if (typeof value.seat === "number") {
          return { requestId, input: { type, requestId, seat: value.seat, level: value.level } };
        }
      }
      break;
    case "removeCpu":
    case "removePlayer":
      if ("seat" in value && typeof value.seat === "number") {
        return { requestId, input: { type, requestId, seat: value.seat } };
      }
      break;
    case "ready":
      if ("ready" in value && typeof value.ready === "boolean") {
        return { requestId, input: { type, requestId, ready: value.ready } };
      }
      break;
    case "resign":
      return { requestId, input: { type, requestId } };
    case "chat":
      if ("text" in value && typeof value.text === "string") {
        return { requestId, input: { type, requestId, text: value.text } };
      }
      break;
    case "stamp":
      if ("stamp" in value && typeof value.stamp === "string") {
        return { requestId, input: { type, requestId, stamp: value.stamp } };
      }
      break;
    case "act":
      if ("action" in value && "version" in value && typeof value.version === "string") {
        return {
          requestId,
          input: { type, requestId, action: value.action, version: value.version },
        };
      }
      break;
  }
  return { requestId };
}

export function sendRoomMessage(ws: WebSocket, message: ServerMessage): void {
  ws.send(JSON.stringify(message));
}
