import type { CreateRatedRoomInput, RatedTicketInput } from "@tetraboard/realtime-api";
import { isQueueTicket } from "./open.ts";
import type { Candidate } from "./pairing.ts";

const migrations = [
  `CREATE TABLE sequence (value INTEGER NOT NULL);
   INSERT INTO sequence VALUES (0);
   CREATE TABLE players (
     account_id TEXT PRIMARY KEY, game_id TEXT NOT NULL, seq INTEGER NOT NULL UNIQUE,
     joined_at INTEGER NOT NULL, rating REAL NOT NULL, sigma REAL, games INTEGER NOT NULL,
     state TEXT NOT NULL DEFAULT 'waiting', room_id TEXT, disconnected_at INTEGER,
     cancelled INTEGER NOT NULL DEFAULT 0, matched_at INTEGER, leave_at INTEGER, retry_at INTEGER
   );
   CREATE INDEX players_room ON players(room_id);
   CREATE TABLE groups_pending (room_id TEXT PRIMARY KEY, progress TEXT NOT NULL);
   CREATE TABLE recent (account_id TEXT PRIMARY KEY, matched_at INTEGER NOT NULL);
   CREATE TABLE tickets (token TEXT PRIMARY KEY, issued_at INTEGER NOT NULL, data TEXT NOT NULL);`,
];

export function migrate(storage: DurableObjectStorage) {
  const version = storage.kv.get<number>("schema-version") ?? 0;
  for (const [index, sql] of migrations.entries()) {
    if (index < version) continue;
    storage.transactionSync(() => {
      storage.sql.exec(sql);
      storage.kv.put("schema-version", index + 1);
    });
  }
}

export type Player = Candidate & {
  game_id: string;
  state: "waiting" | "matching" | "matched";
  room_id: string | null;
  cancelled: number;
  matched_at: number | null;
  retry_at: number | null;
};

export type Progress =
  | ({
      step: "entries";
      gameId: string;
      settings: unknown;
      accountIds: string[];
    } & ({ order?: never; tierId?: never } | { order: (string | null)[]; tierId: string }))
  | { step: "create"; input: CreateRatedRoomInput; attempts: number }
  | { step: "release"; discard: boolean; deleted: string[]; keepEntries?: boolean };

export function saveProgress(sql: SqlStorage, roomId: string, progress: Progress) {
  sql.exec("INSERT OR REPLACE INTO groups_pending VALUES (?, ?)", roomId, JSON.stringify(progress));
}

export function issue(sql: SqlStorage, input: RatedTicketInput) {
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

export function consume(sql: SqlStorage, token: string) {
  if (!isQueueTicket(token)) return null;
  const [row] = sql
    .exec<{ issued_at: number; data: string }>(
      "DELETE FROM tickets WHERE token = ? RETURNING issued_at, data",
      token,
    )
    .toArray();
  if (!row || row.issued_at + 60_000 <= Date.now()) return null;
  return { ...(JSON.parse(row.data) as RatedTicketInput), issuedAt: row.issued_at };
}
