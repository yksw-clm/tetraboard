import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { invalid, json, stringField, writeRows } from "./jsonl.ts";
import type { InputRow, Row } from "./jsonl.ts";

export const accountExportTables = [
  {
    table: "user",
    from: '"user"',
    key: "id",
    columns: [
      "id",
      "createdAt",
      "publicProfileId",
      "name",
      "username",
      "avatarPresetId",
      "profileMessage",
      "favoriteGames",
      "updatedAt",
      "isAnonymous",
      "guestNameCustomized",
    ],
  },
  {
    table: "account",
    from: "account",
    key: "id",
    columns: ["id", "userId", "providerId", "accountId", "createdAt"],
  },
  {
    table: "guest_sessions",
    from: "guest_sessions",
    key: "token_hash",
    columns: ["token_hash", "account_id", "expires_at_ms", "registered_at_ms"],
  },
  {
    table: "guest_account_merges",
    from: "guest_account_merges",
    key: "guest_id",
    columns: ["guest_id", "account_id", "merged_at_ms"],
  },
] as const;

type ExportTable = {
  table: string;
  from: string;
  keys: readonly string[];
  columns: readonly string[];
  pageSize: number;
  filter?: string;
};

const finalizedTournament = "finalized_at_ms IS NOT NULL";
const finalizedTournamentKey = `tournament_key IN (SELECT key FROM tournaments WHERE ${finalizedTournament})`;

export const legacyTables: readonly ExportTable[] = [
  ...accountExportTables.map(({ key, ...table }) => ({ ...table, keys: [key], pageSize: 500 })),
  {
    table: "matches",
    from: "matches",
    keys: ["id"],
    columns: ["id", "game", "mode", "started_at_ms", "ended_at_ms", "record_json"],
    pageSize: 5,
  },
  {
    table: "match_event_chunks",
    from: "match_event_chunks",
    keys: ["match_id", "chunk_index"],
    columns: ["match_id", "chunk_index", "start_index", "event_count", "events_json"],
    pageSize: 5,
  },
  {
    table: "match_participant_accounts",
    from: "match_participant_accounts",
    keys: ["match_id", "player_id"],
    columns: ["match_id", "player_id", "account_id", "state"],
    pageSize: 500,
  },
  {
    table: "elo_rating_changes",
    from: "elo_rating_changes",
    keys: ["match_id", "account_id"],
    columns: ["game", "match_id", "account_id", "rating_before", "rating_after", "rated_games"],
    pageSize: 500,
  },
  {
    table: "skill_rating_changes",
    from: "skill_rating_changes",
    keys: ["match_id", "account_id"],
    columns: [
      "game",
      "match_id",
      "account_id",
      "mu_before",
      "sigma_before",
      "mu_after",
      "sigma_after",
      "rated_games",
    ],
    pageSize: 500,
  },
  {
    table: "tournaments",
    from: "tournaments",
    keys: ["key"],
    columns: ["key", "public_id", "name", "game", "starts_at_ms", "ends_at_ms", "finalized_at_ms"],
    pageSize: 500,
    filter: finalizedTournament,
  },
  {
    table: "tournament_entries",
    from: "tournament_entries",
    keys: ["id"],
    columns: ["id", "tournament_key", "account_id", "deleted"],
    pageSize: 500,
    filter: finalizedTournamentKey,
  },
  {
    table: "tournament_scores",
    from: "tournament_scores",
    keys: ["entry_id"],
    columns: ["entry_id", "tournament_key", "points_units", "games", "final_rank"],
    pageSize: 500,
    filter: finalizedTournamentKey,
  },
];

export type LegacyData = Record<(typeof accountExportTables)[number]["table"], Row[]>;
export const providers = ["google", "discord", "x"] as const;

export function identity(input: InputRow) {
  const legacy = input.row.providerId;
  if (legacy !== "google" && legacy !== "discord" && legacy !== "twitter")
    invalid(input, "対応する providerId");
  return {
    provider: legacy === "twitter" ? "x" : legacy,
    subject: stringField(input, "accountId"),
  };
}

export function writeLegacyRows(
  directory: string,
  { table, columns }: ExportTable,
  rows: Row[],
  append = false,
): void {
  const fields = columns.filter((column) => table !== "account" || column !== "id");
  writeRows(
    directory,
    table + ".jsonl",
    rows.map((row) => Object.fromEntries(fields.map((field) => [field, row[field]]))),
    append,
  );
}

export function writeLegacyManifest(
  directory: string,
  timestamp: number,
  synthetic: boolean,
  tables: Record<string, number>,
  sourceD1Fingerprint?: string,
): void {
  writeFileSync(
    join(directory, "manifest.json"),
    json({ format: 2, exportedAt: timestamp, synthetic, tables, sourceD1Fingerprint }),
    { mode: 0o600 },
  );
}

export function writeLegacy(
  directory: string,
  timestamp: number,
  data: LegacyData & Partial<Record<string, Row[]>>,
  synthetic: boolean,
): void {
  const tables: Record<string, number> = {};
  const rowsByTable: Partial<Record<string, Row[]>> = data;
  for (const schema of legacyTables) {
    const rows = rowsByTable[schema.table] ?? [];
    writeLegacyRows(directory, schema, rows);
    tables[schema.table] = rows.length;
  }
  writeLegacyManifest(directory, timestamp, synthetic, tables);
}
