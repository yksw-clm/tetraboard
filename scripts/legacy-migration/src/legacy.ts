import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { invalid, json, stringField, writeRows } from "./jsonl.ts";
import type { InputRow, Row } from "./jsonl.ts";

export const legacyTables = [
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
      "updatedAt",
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

export type LegacyData = Record<(typeof legacyTables)[number]["table"], Row[]>;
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

export function writeLegacy(
  directory: string,
  timestamp: number,
  data: LegacyData,
  synthetic: boolean,
): void {
  const tables: Record<string, number> = {};
  for (const { table, columns } of legacyTables) {
    const rows = data[table];
    const fields = columns.filter((column) => table !== "account" || column !== "id");
    writeRows(
      directory,
      table + ".jsonl",
      rows.map((row) => Object.fromEntries(fields.map((field) => [field, row[field]]))),
    );
    tables[table] = rows.length;
  }
  writeFileSync(
    join(directory, "manifest.json"),
    json({ format: 1, exportedAt: timestamp, synthetic, tables }),
    { mode: 0o600 },
  );
}
