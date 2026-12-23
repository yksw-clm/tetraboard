import type { RatedTicketInput, TournamentTicketInput } from "@tetraboard/realtime-api";

type Ticket =
  | (RatedTicketInput & { kind: "rated" })
  | (Omit<TournamentTicketInput, "tournament" | "address"> & {
      kind: "tournament";
      tournamentId: string;
      addressKey: string | null;
    });

export const ticketSchema =
  "CREATE TABLE tickets (token TEXT PRIMARY KEY, issued_at INTEGER NOT NULL, data TEXT NOT NULL);";

/** 待ち行列の券の形（期限の 13 桁と乱数）。 */
export function isQueueTicket(token: string): boolean {
  return /^\d{13}[A-Za-z0-9_-]{43}$/.test(token);
}

export function issue(sql: SqlStorage, input: Ticket) {
  const now = Date.now();
  const random = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
  const token = String(now + 60_000).padStart(13, "0") + random;
  sql.exec("DELETE FROM tickets WHERE token < ?", String(now + 1).padStart(13, "0"));
  sql.exec("INSERT INTO tickets VALUES (?, ?, ?)", token, now, JSON.stringify(input));
  return token;
}

export function deleteTickets(
  sql: SqlStorage,
  accountId: string,
  session?: string,
  exceptSession?: string,
): void {
  sql.exec(
    "DELETE FROM tickets WHERE json_extract(data, '$.accountId') = ?1 AND (?2 IS NULL OR json_extract(data, '$.session') = ?2) AND (?3 IS NULL OR json_extract(data, '$.session') IS NOT ?3)",
    accountId,
    session ?? null,
    exceptSession ?? null,
  );
}

export function consume<K extends Ticket["kind"]>(sql: SqlStorage, token: string, kind: K) {
  if (!isQueueTicket(token)) return null;
  const [row] = sql
    .exec<{ issued_at: number; data: string }>(
      "DELETE FROM tickets WHERE token = ? RETURNING issued_at, data",
      token,
    )
    .toArray();
  if (!row || row.issued_at + 60_000 <= Date.now()) return null;
  const data = JSON.parse(row.data) as Ticket | RatedTicketInput;
  if (("kind" in data ? data.kind : "rated") !== kind) return null;
  return { ...data, kind, issuedAt: row.issued_at } as Extract<Ticket, { kind: K }> & {
    issuedAt: number;
  };
}
