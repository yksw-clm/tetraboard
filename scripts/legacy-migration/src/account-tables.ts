import { integer, readRows, stringField } from "./jsonl.ts";
import type { InputRow } from "./jsonl.ts";

export const accountTables = [
  { table: "accounts", key: "id", strings: ["id"], integers: ["created_at"] },
  {
    table: "account_identities",
    key: "subject",
    strings: ["provider", "subject", "account_id"],
    integers: ["created_at"],
  },
  {
    table: "account_merges",
    key: "source_account_id",
    strings: ["source_account_id", "target_account_id"],
    integers: ["merged_at"],
  },
  {
    table: "sessions",
    key: "token_hash",
    strings: ["token_hash", "account_id"],
    integers: ["created_at", "expires_at", "max_age_ms"],
  },
  {
    table: "legacy_profile_ids",
    key: "public_profile_id",
    strings: ["public_profile_id", "account_id"],
    integers: [],
  },
] as const;

export type AccountTable = (typeof accountTables)[number];
export type SqlValue = number | string;

export function tableRows(directory: string, { table, strings, integers }: AccountTable) {
  return readRows(directory, table + ".jsonl").map((input): InputRow & { values: SqlValue[] } => ({
    ...input,
    values: [
      ...strings.map((column) => stringField(input, column)),
      ...integers.map((column) => integer(input.row[column], input, column)),
    ],
  }));
}
