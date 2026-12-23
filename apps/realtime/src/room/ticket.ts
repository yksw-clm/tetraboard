import type { PlayerId } from "@tetraboard/realtime-api";

const ticketPrefix = "ticket:";
const ticketLifetime = 60_000;

interface Ticket {
  readonly playerId: PlayerId | null;
  readonly expiresAt: number;
  readonly session?: string;
}

function padTimestamp(timestamp: number): string {
  return String(timestamp).padStart(13, "0");
}

export function issueRoomTicket(
  kv: SyncKvStorage,
  playerId: PlayerId | null,
  session?: string,
): string {
  const now = Date.now();
  const expiresAt = now + ticketLifetime;
  for (const [key, ticket] of kv.list<Ticket>({
    prefix: ticketPrefix,
    end: ticketPrefix + padTimestamp(now + 1),
  })) {
    if (ticket.expiresAt <= now) kv.delete(key);
  }

  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const random = btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
  const token = padTimestamp(expiresAt) + random;
  kv.put<Ticket>(ticketPrefix + token, {
    playerId,
    expiresAt,
    ...(session === undefined ? {} : { session }),
  });
  return token;
}

export function deleteRoomTickets(
  kv: SyncKvStorage,
  playerId: PlayerId,
  session?: string,
  exceptSession?: string,
): void {
  for (const [key, ticket] of kv.list<Ticket>({ prefix: ticketPrefix })) {
    if (
      ticket.playerId === playerId &&
      (session === undefined || ticket.session === session) &&
      (exceptSession === undefined || ticket.session !== exceptSession)
    ) {
      kv.delete(key);
    }
  }
}

export function consumeRoomTicket(kv: SyncKvStorage, token: string): Ticket | null {
  if (token.length !== 56 || !/^\d{13}[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const key = ticketPrefix + token;
  const ticket = kv.get<Ticket>(key);
  if (ticket === undefined) return null;
  kv.delete(key);
  return ticket.expiresAt > Date.now() ? ticket : null;
}
