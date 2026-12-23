import type { CreateTournamentRoomInput, TournamentQueueMessage } from "@tetraboard/realtime-api";
import { ticketSchema } from "../queue/tickets.ts";

export function migrateQueue(storage: DurableObjectStorage) {
  if (storage.kv.get("schema-version")) return;
  storage.transactionSync(() => {
    storage.sql.exec(`
      CREATE TABLE sequence (value INTEGER NOT NULL);
      INSERT INTO sequence VALUES (0);
      CREATE TABLE players (
        account_id TEXT PRIMARY KEY, seq INTEGER NOT NULL UNIQUE, mu REAL NOT NULL,
        address_key TEXT, joined_at INTEGER NOT NULL, state TEXT NOT NULL DEFAULT 'waiting',
        room_id TEXT, disconnected_at INTEGER, cancelled INTEGER NOT NULL DEFAULT 0,
        matched_at INTEGER, leave_at INTEGER, retry_at INTEGER, departure_due INTEGER
      );
      CREATE INDEX players_room ON players(room_id);
      CREATE TABLE groups_pending (
        room_id TEXT PRIMARY KEY, progress TEXT NOT NULL, retry_at INTEGER, errors INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE recent (account_id TEXT PRIMARY KEY, matched_at INTEGER NOT NULL);
      CREATE TABLE last_groups (account_id TEXT PRIMARY KEY, group_key TEXT NOT NULL, had_cpu INTEGER NOT NULL);
      CREATE TABLE [returning] (account_id TEXT PRIMARY KEY, seq INTEGER NOT NULL, until INTEGER NOT NULL);
      CREATE TABLE rooms (room_id TEXT PRIMARY KEY, created_at INTEGER NOT NULL, state TEXT NOT NULL, match_id TEXT);
      ${ticketSchema}
    `);
    storage.kv.put("schema-version", 1);
  });
}

export type Player = {
  account_id: string;
  seq: number;
  mu: number;
  address_key: string | null;
  state: "waiting" | "matching" | "matched";
  room_id: string | null;
  disconnected_at: number | null;
  cancelled: number;
};

export type WaitingMessage = Extract<TournamentQueueMessage, { type: "waiting" }>;

export type Failure =
  | "account_deleted"
  | "account_suspended"
  | "playing_elsewhere"
  | "closed"
  | "create_failed";
export type FormationResult =
  | { kind: "matched" }
  | {
      kind: "release";
      failures: Record<string, Failure>;
      retryAt?: number;
      uncertain?: boolean;
      /** ルームが開始を止めていた（match_start_paused）。 */
      startPaused?: boolean;
    };

export type Progress = {
  input: CreateTournamentRoomInput;
  accountIds: string[];
  createdAt: number;
} & (
  | { step: "claim" }
  | { step: "create"; attempts: number }
  | { step: "release"; result: Extract<FormationResult, { kind: "release" }> }
);

export function saveProgress(sql: SqlStorage, progress: Progress) {
  sql.exec(
    `INSERT INTO groups_pending (room_id, progress) VALUES (?, ?)
     ON CONFLICT(room_id) DO UPDATE SET progress = excluded.progress`,
    progress.input.roomId,
    JSON.stringify(progress),
  );
}
