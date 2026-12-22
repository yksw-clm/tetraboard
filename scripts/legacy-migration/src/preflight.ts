import { primaryKey, tableColumns } from "./account-tables.ts";
import { readBaseline, saveBaseline, tableCounts } from "./baseline.ts";
import { compareRows } from "./compare-rows.ts";
import type { Comparison, TableRows } from "./compare-rows.ts";
import type { D1 } from "./d1.ts";
import { json } from "./jsonl.ts";
import { publishFile } from "./paths.ts";
import { stageTableNames, tableStageDefinition } from "./stages.ts";
import type { Count, TableStage } from "./stages.ts";

export function preflight(
  work: string,
  d1: D1,
  rowsByTable: Map<string, TableRows>,
  requireEmpty: boolean,
  stage: TableStage,
  checks: Record<string, Count>,
): "ok" | "not-empty" | "collision" {
  const definition = tableStageDefinition(stage);
  const tables = stageTableNames(definition);
  const name = `preflight${definition.reportSuffix}.json`;
  const conversion = definition.conversionChecks ? { conversion: checks } : {};
  const baseline = readBaseline(work, d1, stage, tables);
  const before = tableCounts(d1, tables);
  if (
    requireEmpty &&
    definition.tables.some((schema) => !schema.allowNonempty && before[schema.table] !== 0)
  ) {
    publishFile(work, "reports", name, json({ ...conversion, require_empty: before }), true);
    return "not-empty";
  }

  const report: Record<string, Record<string, number>> = {};
  const comparisons: (Comparison & {
    label: string;
    count: Record<string, number>;
    columns: string[];
  })[] = [];
  for (const schema of definition.tables) {
    const { table } = schema;
    const rows = rowsByTable.get(table) ?? [];
    const columns = tableColumns(schema);
    const count: Record<string, number> = {};
    report[table] = count;
    for (const key of [primaryKey(schema), ...(schema.unique ?? [])]) {
      const label =
        table === "account_identities" && key[0] === "subject" ? "provider,subject" : key.join(",");
      count[label] = 0;
      comparisons.push({
        schema,
        key,
        label,
        count,
        columns,
        rows: rows.filter(({ row }) => key.every((column) => row[column] !== null)),
      });
    }
  }
  for (const {
    comparison: { schema, columns, count, label },
    input,
    actual,
  } of compareRows(d1, comparisons)) {
    if (!actual) continue;
    const same = columns.every((column, index) => actual[column] === input.values[index]);
    const partial =
      schema.events &&
      typeof actual.events === "string" &&
      typeof input.row.events === "string" &&
      input.row.events.startsWith(actual.events);
    if ((!baseline && definition.newRowsOnly) || (!same && !partial)) count[label]!++;
  }
  publishFile(work, "reports", name, json({ ...conversion, ...report }), true);
  if (Object.values(report).some((counts) => Object.values(counts).some((count) => count !== 0)))
    return "collision";
  saveBaseline(work, d1, before, stage, tables);
  return "ok";
}
