import { accountTables, tableColumns, tableRows } from "./account-tables.ts";
import { checkStageOrder, finishCleanup, readBaseline } from "./baseline.ts";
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
  "NOT EXISTS (SELECT 1 FROM profiles WHERE account_id = accounts.id)",
  "NOT EXISTS (SELECT 1 FROM handle_history WHERE account_id = accounts.id)",
].join(" AND ");

const handleGuard =
  "NOT EXISTS (SELECT 1 FROM profiles WHERE profiles.handle = handle_history.handle)";

export function cleanup(work: string, force: boolean, connect?: () => D1): boolean {
  const source = stagePath(work, "convert");
  const { synthetic } = manifest(source);
  checkCleanup(synthetic);
  const d1 = connect?.();
  if (d1) {
    checkWriteTarget(synthetic, d1.remoteName);
    checkStageOrder(work, d1);
  }
  const before = d1 && readBaseline(work, d1);
  if (d1 && !before) violation("cleanup", 1, "投入前の件数の控えが必要");
  const batches: string[] = [];
  for (const schema of accountTables.toReversed()) {
    const columns = tableColumns(schema);
    const tuples = tableRows(source, schema).map((input) => ({
      ...input,
      sql: "(" + input.values.map((value) => literal(value, input)).join(", ") + ")",
    }));
    const guard =
      schema.table === "accounts"
        ? " AND " + guards
        : schema.table === "handle_history"
          ? " AND " + handleGuard
          : "";
    // NULL の列も比べるため、profiles は行の比較に IN ではなく IS を使う。
    const nullable = "nullableStrings" in schema;
    const matching = columns.map((column) => schema.table + "." + column).join(", ");
    const values = columns.map((_, index) => "expected.column" + (index + 1)).join(", ");
    batches.push(
      ...statements(
        nullable
          ? `DELETE FROM ${schema.table} WHERE EXISTS (SELECT 1 FROM (VALUES `
          : `DELETE FROM ${schema.table} WHERE (${columns.join(", ")}) IN (VALUES `,
        ", ",
        nullable
          ? `) AS expected WHERE (${matching}) IS (${values}))${schema.table === "profiles" ? " AND avatar_image IS NULL" : ""};`
          : `)${guard};`,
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
