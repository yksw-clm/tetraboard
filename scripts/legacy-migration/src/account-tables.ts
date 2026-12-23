import { invalid, integer, readRows, stringField } from "./jsonl.ts";
import type { InputRow } from "./jsonl.ts";

export const accountCleanupGuard = [
  "NOT EXISTS (SELECT 1 FROM account_identities WHERE account_id = accounts.id)",
  "NOT EXISTS (SELECT 1 FROM sessions WHERE account_id = accounts.id)",
  "NOT EXISTS (SELECT 1 FROM account_merges WHERE target_account_id = accounts.id)",
  "NOT EXISTS (SELECT 1 FROM profiles WHERE account_id = accounts.id)",
  "NOT EXISTS (SELECT 1 FROM handle_history WHERE account_id = accounts.id)",
  "NOT EXISTS (SELECT 1 FROM legacy_record_accounts WHERE account_id = accounts.id)",
  "NOT EXISTS (SELECT 1 FROM ratings WHERE account_id = accounts.id)",
  "NOT EXISTS (SELECT 1 FROM legacy_tournament_results WHERE account_id = accounts.id)",
].join(" AND ");

const constraints = {
  accounts: [],
  handle_history: [
    ["history_account_exists", "EXISTS (SELECT 1 FROM accounts WHERE id = t.account_id)"],
    ["handle_claimed_at", "t.claimed_at <> $exportedAt"],
  ],
  profiles: [["profile_account_exists", "EXISTS (SELECT 1 FROM accounts WHERE id = t.account_id)"]],
  account_identities: [
    ["identity_account_exists", "EXISTS (SELECT 1 FROM accounts WHERE id = t.account_id)"],
  ],
  account_merges: [
    ["merge_source_absent", "NOT EXISTS (SELECT 1 FROM accounts WHERE id = t.source_account_id)"],
    ["merge_target_exists", "EXISTS (SELECT 1 FROM accounts WHERE id = t.target_account_id)"],
  ],
  sessions: [
    ["session_account_exists", "EXISTS (SELECT 1 FROM accounts WHERE id = t.account_id)"],
    ["session_unexpired", "t.expires_at > $exportedAt"],
    ["session_id_valid", "t.id IS NOT NULL AND length(t.id) = 32 AND t.id NOT GLOB '*[^0-9a-f]*'"],
    ["session_device_unknown", "t.device IS NULL"],
    [
      "session_account_is_guest",
      "NOT EXISTS (SELECT 1 FROM account_identities WHERE account_id = t.account_id)",
    ],
  ],
  legacy_profile_ids: [
    [
      "profile_id_account_exists",
      "EXISTS (SELECT 1 FROM accounts WHERE id = t.account_id) OR EXISTS (SELECT 1 FROM account_merges WHERE source_account_id = t.account_id)",
    ],
  ],
} as const;

export const accountTables = [
  {
    table: "accounts",
    key: "id",
    strings: ["id"],
    integers: ["created_at"],
    cleanupGuard: accountCleanupGuard,
  },
  {
    table: "handle_history",
    checks: constraints.handle_history,
    key: "handle",
    cleanupGuard:
      "NOT EXISTS (SELECT 1 FROM profiles WHERE profiles.handle = handle_history.handle)",
    strings: ["handle", "account_id"],
    integers: ["claimed_at"],
  },
  {
    table: "profiles",
    checks: constraints.profiles,
    key: "account_id",
    unique: [["handle"]],
    strings: ["account_id"],
    nullableStrings: ["display_name", "handle", "avatar_preset", "message", "favorite_games"],
    integers: ["updated_at"],
    // 画像の段が画像を付けたプロフィールは、画像の段の後片付けまで残す。
    cleanupGuard: "avatar_image IS NULL",
  },
  {
    table: "account_identities",
    checks: constraints.account_identities,
    key: "subject",
    keyTail: ["provider"],
    unique: [["account_id", "provider"]],
    strings: ["provider", "subject", "account_id"],
    integers: ["created_at"],
  },
  {
    table: "account_merges",
    checks: constraints.account_merges,
    key: "source_account_id",
    strings: ["source_account_id", "target_account_id"],
    integers: ["merged_at"],
  },
  {
    table: "sessions",
    checks: constraints.sessions,
    key: "token_hash",
    strings: ["token_hash", "account_id", "id"],
    nullableStrings: ["device"],
    integers: ["created_at", "expires_at", "max_age_ms"],
  },
  {
    table: "legacy_profile_ids",
    checks: constraints.legacy_profile_ids,
    key: "public_profile_id",
    strings: ["public_profile_id", "account_id"],
    integers: [],
  },
] as const;

export type SqlValue = number | string | null;

export type TableSchema = {
  table: string;
  key: string;
  keyTail?: readonly string[];
  unique?: readonly (readonly string[])[];
  strings: readonly string[];
  integers: readonly string[];
  nullableStrings?: readonly string[];
  nullableIntegers?: readonly string[];
  numbers?: readonly string[];
  nullableNumbers?: readonly string[];
  events?: true;
  allowNonempty?: true;
  cleanupGuard?: string;
  checks?: readonly (readonly [string, string])[];
};

export function primaryKey(schema: TableSchema): readonly string[] {
  return [schema.key, ...(schema.keyTail ?? [])];
}

export function tableColumns(schema: TableSchema) {
  const {
    strings,
    nullableStrings = [],
    integers,
    nullableIntegers = [],
    numbers = [],
    nullableNumbers = [],
  } = schema;
  return [
    ...strings,
    ...nullableStrings,
    ...integers,
    ...nullableIntegers,
    ...numbers,
    ...nullableNumbers,
  ];
}

export function tableRows(directory: string, schema: TableSchema, keysOnly = false) {
  const columns = keysOnly ? primaryKey(schema) : tableColumns(schema);
  return readRows(directory, schema.table + ".jsonl").map(
    (input): InputRow & { values: SqlValue[] } => ({
      ...input,
      values: columns.map((column) => {
        const value = input.row[column];
        if (
          schema.nullableStrings?.includes(column) ||
          schema.nullableIntegers?.includes(column) ||
          schema.nullableNumbers?.includes(column)
        ) {
          if (value === null) return null;
        }
        if (schema.integers.includes(column) || schema.nullableIntegers?.includes(column))
          return integer(value, input, column);
        if (schema.numbers?.includes(column) || schema.nullableNumbers?.includes(column)) {
          if (typeof value !== "number" || !Number.isFinite(value))
            invalid(input, column + " は有限の数");
          return value;
        }
        return stringField(input, column);
      }),
    }),
  );
}
