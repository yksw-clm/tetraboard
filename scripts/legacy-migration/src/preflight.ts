import { accountTables, tableColumns } from "./account-tables.ts";
import type { AccountTable, tableRows } from "./account-tables.ts";
import { readBaseline, saveBaseline, tableCounts } from "./baseline.ts";
import type { D1 } from "./d1.ts";
import { json } from "./jsonl.ts";
import type { Row } from "./jsonl.ts";
import { publishFile } from "./paths.ts";

export function preflight(
  work: string,
  d1: D1,
  rowsByTable: Map<AccountTable["table"], ReturnType<typeof tableRows>>,
  requireEmpty: boolean,
): "ok" | "not-empty" | "collision" {
  readBaseline(work, d1);
  const before = tableCounts(d1);
  if (requireEmpty && Object.values(before).some((count) => count !== 0)) {
    publishFile(work, "reports", "preflight.json", json({ require_empty: before }), true);
    return "not-empty";
  }

  const report: Record<string, Record<string, number>> = {};
  for (const schema of accountTables) {
    const { table, key } = schema;
    const rows = rowsByTable.get(table) ?? [];
    const columns = tableColumns(schema);
    const count: Record<string, number> = {};
    report[table] = count;
    const compound = table === "account_identities";
    const keys = compound
      ? ["subject", "account_id"]
      : table === "profiles"
        ? [key, "handle"]
        : [key];
    for (const column of keys) {
      const label = compound
        ? column === "subject"
          ? "provider,subject"
          : "account_id,provider"
        : column;
      const rowKey = (row: Row) =>
        JSON.stringify(compound ? [row[column], row.provider] : [row[column]]);
      let conflicts = 0;
      const keyed = rows.filter(({ row }) => row[column] !== null);
      for (let start = 0; start < keyed.length; start += 100) {
        const batch = keyed.slice(start, start + 100);
        const params = batch.map(({ row }) => String(row[column]));
        const found = d1.query<Row>(
          `SELECT ${columns.join(", ")} FROM ${table} WHERE ${column} IN (${params.map(() => "?").join(", ")})`,
          params,
        );
        const existing = new Map(found.map((row) => [rowKey(row), row]));
        for (const input of batch) {
          const match = existing.get(rowKey(input.row));
          if (match && columns.some((name, index) => match[name] !== input.values[index]))
            conflicts++;
        }
      }
      count[label] = conflicts;
    }
  }
  publishFile(work, "reports", "preflight.json", json(report), true);
  if (Object.values(report).some((counts) => Object.values(counts).some((count) => count !== 0)))
    return "collision";
  saveBaseline(work, d1, before);
  return "ok";
}
