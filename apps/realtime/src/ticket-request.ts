import { TICKET_PROTOCOL_PREFIX } from "@tetraboard/realtime-api";

export function readTicket(request: Request): { token: string; via: "protocol" | "query" } | null {
  const protocols = request.headers.get("Sec-WebSocket-Protocol")?.split(",") ?? [];
  for (const value of protocols) {
    const protocol = value.trim();
    if (protocol.startsWith(TICKET_PROTOCOL_PREFIX)) {
      return { token: protocol.slice(TICKET_PROTOCOL_PREFIX.length), via: "protocol" };
    }
  }

  const token = new URL(request.url).searchParams.get("ticket");
  return token === null ? null : { token, via: "query" };
}
