import { TICKET_PROTOCOL, TICKET_PROTOCOL_PREFIX } from "@tetraboard/realtime-api";

export function ticketProtocolHeaders(ticket: string) {
  return { "Sec-WebSocket-Protocol": `${TICKET_PROTOCOL}, ${TICKET_PROTOCOL_PREFIX}${ticket}` };
}
