import { accountTables, tableRows } from "./account-tables.ts";
import { finishCleanup, readBaseline } from "./baseline.ts";
import { checkCleanup, checkWriteTarget } from "./guards.ts";
import { manifest } from "./jsonl.ts";
import { violation } from "./errors.ts";
import type { D1 } from "./d1.ts";
import { publishFile, stagePath } from "./paths.ts";
import { applyStatements, literal, statements } from "./sql.ts";

const guards = [
  "NOT EXISTS (SELECT 1 FROM account_identities WHERE account_id = accounts.id)",
  "NOT EXISTS (SELECT 1 FROM sessions WHERE account_id = accounts.id)",
  "NOT EXISTS (SELECT 1 FROM account_merges WHERE target_account_id = accounts.id)",
].join(" AND ");

export function cleanup(work: string, force: boolean, connect?: () => D1): boolean {
  const source = stagePath(work, "convert");
  const { synthetic } = manifest(source);
  checkCleanup(synthetic);
  const d1 = connect?.();
  if (d1) checkWriteTarget(synthetic, d1.remoteName);
  const before = d1 && readBaseline(work, d1);
  if (d1 && !before) violation("cleanup", 1, "投入前の件数の控えが必要");
  const batches: string[] = [];
  const [accounts, identities, merges, sessions, profileIds] = accountTables;
  for (const schema of [profileIds, sessions, identities, merges, accounts]) {
    const columns = [...schema.strings, ...schema.integers].join(", ");
    const tuples = tableRows(source, schema).map((input) => ({
      ...input,
      sql: "(" + input.values.map((value) => literal(value, input)).join(", ") + ")",
    }));
    const guard = schema.table === "accounts" ? " AND " + guards : "";
    batches.push(
      ...statements(
        `DELETE FROM ${schema.table} WHERE (${columns}) IN (VALUES `,
        ", ",
        `)${guard};`,
        tuples,
      ),
    );
  }
  const name = "cleanup.sql";
  publishFile(work, "load", name, batches.join(""), force);
  if (d1 && before) {
    applyStatements(
      d1,
      batches.map((sql, index) => ({ name, sql, line: index + 1 })),
    );
    return finishCleanup(work, d1, before);
  }
  return true;
}
