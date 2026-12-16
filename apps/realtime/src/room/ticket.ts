import type { PlayerId } from "@tetraboard/realtime-api";

const ticketPrefix = "ticket:";
const ticketLifetime = 60_000;

interface Ticket {
  readonly playerId: PlayerId | null;
  readonly expiresAt: number;
}

export function issueRoomTicket(kv: SyncKvStorage, playerId: PlayerId | null): string {
  const now = Date.now();
  for (const [key, ticket] of kv.list<Ticket>({ prefix: ticketPrefix })) {
    if (ticket.expiresAt <= now) kv.delete(key);
  }

  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const token = btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
  kv.put<Ticket>(ticketPrefix + token, { playerId, expiresAt: now + ticketLifetime });
  return token;
}

export function consumeRoomTicket(kv: SyncKvStorage, token: string): Ticket | null {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const key = ticketPrefix + token;
  const ticket = kv.get<Ticket>(key);
  if (ticket === undefined) return null;
  kv.delete(key);
  return ticket.expiresAt > Date.now() ? ticket : null;
}
