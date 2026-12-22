import { primaryKey, tableColumns, tableRows } from "../account-tables.ts";
import { checkStageOrder, readBaseline, tableCounts } from "../baseline.ts";
import { compareRows } from "../compare-rows.ts";
import type { D1 } from "../d1.ts";
import { violation } from "../errors.ts";
import { manifest, json } from "../jsonl.ts";
import { publishFile, stagePath } from "../paths.ts";
import { stageTableNames, tableStageDefinition } from "../stages.ts";
import type { ConversionOptions, Count, TableStage } from "../stages.ts";

import { conversionItems } from "./match-report.ts";

export function verify(
  work: string,
  force: boolean,
  d1: D1,
  stage: TableStage,
  options: ConversionOptions = {},
): boolean {
  const definition = tableStageDefinition(stage);
  if (options.acceptRatingMismatch !== undefined && !definition.conversionChecks)
    violation("--accept-rating-mismatch", 1, "対局の段で使う");
  const tables = stageTableNames(definition);
  const directory = stagePath(work, definition.source);
  const { exportedAt } = manifest(directory);
  checkStageOrder(work, d1, stage);
  const baseline = readBaseline(work, d1, stage, tables);
  const current = baseline && tableCounts(d1, tables);
  const report: Record<string, Count> = {};
  function record(item: string, ok: boolean) {
    const count = (report[item] ??= { matched: 0, different: 0 });
    if (ok) count.matched++;
    else count.different++;
  }

  if (!baseline) record("baseline_missing", false);
  const counts = new Map<string, number>();
  function* comparisons() {
    for (const schema of definition.tables) {
      const { table } = schema;
      const columns = tableColumns(schema);
      const checks = (schema.checks ?? []).map(
        ([name, sql]) => [name, sql.replaceAll("$exportedAt", String(exportedAt))] as const,
      );
      const expected = tableRows(directory, schema);
      counts.set(table, expected.length);
      report[table] = { matched: 0, different: 0 };
      for (const [name] of checks) report[name] = { matched: 0, different: 0 };
      if (baseline && current)
        record(table + "_count", baseline[table]! + expected.length === current[table]);
      yield { schema, rows: expected, key: primaryKey(schema), columns, checks };
    }
  }
  for (const {
    comparison: { schema, columns, checks },
    input,
    actual,
  } of compareRows(d1, comparisons())) {
    const same =
      actual !== undefined &&
      columns.every((column, index) => actual[column] === input.values[index]);
    record(schema.table, same);
    for (const [name] of checks)
      record(
        name,
        actual?.[name] === 1 &&
          (name !== "handle_claimed_at" || actual.claimed_at === input.row.claimed_at),
      );
  }
  const conversion =
    definition.conversionChecks?.(work, counts, options.acceptRatingMismatch) ?? {};
  Object.assign(report, conversion);
  publishFile(work, "reports", `verify${definition.reportSuffix}.json`, json(report), force);
  options.printItems?.(conversionItems(conversion));
  return Object.values(report).every(({ different }) => different === 0);
}
