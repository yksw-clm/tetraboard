import { accountTables, tableColumns, tableRows } from "../account-tables.ts";
import type { AccountTable } from "../account-tables.ts";
import type { D1 } from "../d1.ts";
import { checkStageOrder, readBaseline, tableCounts } from "../baseline.ts";
import { manifest, json } from "../jsonl.ts";
import type { Row } from "../jsonl.ts";
import { providers } from "../legacy.ts";
import { publishFile, stagePath } from "../paths.ts";

const constraints = {
  accounts: [],
  handle_history: [
    ["history_account_exists", "EXISTS (SELECT 1 FROM accounts WHERE id = t.account_id)"],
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

type Count = { matched: number; different: number };

export function verifyAccounts(work: string, force: boolean, d1: D1): boolean {
  const directory = stagePath(work, "convert");
  const { exportedAt: timestamp } = manifest(directory);
  checkStageOrder(work, d1);
  const baseline = readBaseline(work, d1);
  const current = baseline && tableCounts(d1);
  const report: Record<string, Count> = {};
  function record(item: string, ok: boolean) {
    const count = (report[item] ??= { matched: 0, different: 0 });
    if (ok) count.matched++;
    else count.different++;
  }

  if (!baseline) record("baseline_missing", false);

  function verifyGroup(
    schema: AccountTable,
    expected: ReturnType<typeof tableRows>,
    provider?: string,
  ) {
    const { table, key } = schema;
    const columns = tableColumns(schema);
    const checks = constraints[table];
    const selected = [
      ...columns.map((column) => `t.${column}`),
      ...checks.map(([name, sql]) => `${sql} AS ${name}`),
    ];
    // The provider is from the fixed providers array. The IN list stays within D1's binding limit.
    const providerFilter = provider === undefined ? "" : ` AND t.provider = '${provider}'`;
    for (let start = 0; start < expected.length; start += 100) {
      const rows = expected.slice(start, start + 100);
      const keys = rows.map(({ row }) => String(row[key]));
      const found = d1.query<Row>(
        `SELECT ${selected.join(", ")} FROM ${table} t WHERE t.${key} IN (${keys.map(() => "?").join(", ")})${providerFilter}`,
        keys,
      );
      const byKey = new Map(found.map((row) => [row[key], row]));
      for (const input of rows) {
        const actual = byKey.get(input.row[key]);
        record(
          table,
          actual !== undefined &&
            columns.every((column, index) => actual[column] === input.values[index]),
        );
        for (const [name] of checks) record(name, actual?.[name] === 1);
        if (table === "handle_history")
          record(
            "handle_claimed_at",
            actual !== undefined &&
              actual.claimed_at === input.row.claimed_at &&
              actual.claimed_at !== timestamp,
          );
        if (table === "sessions")
          record(
            "session_unexpired",
            typeof actual?.expires_at === "number" && actual.expires_at > timestamp,
          );
      }
    }
  }

  for (const schema of accountTables) {
    const { table } = schema;
    report[table] = { matched: 0, different: 0 };
    for (const [name] of constraints[table]) report[name] = { matched: 0, different: 0 };
    if (table === "sessions") report.session_unexpired = { matched: 0, different: 0 };
    if (table === "handle_history") report.handle_claimed_at = { matched: 0, different: 0 };
    const rows = tableRows(directory, schema);
    if (baseline && current)
      record(table + "_count", baseline[table] + rows.length === current[table]);
    if (table === "account_identities") {
      for (const provider of providers)
        verifyGroup(
          schema,
          rows.filter(({ row }) => row.provider === provider),
          provider,
        );
      for (const { row } of rows) {
        if (!providers.some((provider) => provider === row.provider)) {
          record(table, false);
          record("identity_account_exists", false);
        }
      }
    } else {
      verifyGroup(schema, rows);
    }
  }
  publishFile(work, "reports", "verify.json", json(report), force);
  return Object.values(report).every(({ different }) => different === 0);
}
