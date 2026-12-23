import { TICKET_PROTOCOL_PREFIX } from "@tetraboard/realtime-api";

export function readTicket(request: Request): string | null {
  const protocols = request.headers.get("Sec-WebSocket-Protocol")?.split(",") ?? [];
  for (const value of protocols) {
    const protocol = value.trim();
    if (protocol.startsWith(TICKET_PROTOCOL_PREFIX)) {
      return protocol.slice(TICKET_PROTOCOL_PREFIX.length);
    }
  }

  return null;
}
