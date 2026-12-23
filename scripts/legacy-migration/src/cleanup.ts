import { rebuildTallyStatements } from "@tetraboard/match-tallies";
import { primaryKey, tableColumns, tableRows } from "./account-tables.ts";
import { checkStageOrder, finishCleanup, readBaseline } from "./baseline.ts";
import { checkCleanup, checkWriteTarget } from "./guards.ts";
import { manifest } from "./jsonl.ts";
import { violation } from "./errors.ts";
import type { D1 } from "./d1.ts";
import { publishFile, stagePath } from "./paths.ts";
import { applyStatements, applyTallyBatch, literal, statements } from "./sql.ts";

import { accountsStage, stageTableNames, tableStageDefinition } from "./stages.ts";
import type { TableStage } from "./stages.ts";

export function cleanup(
  work: string,
  force: boolean,
  connect?: () => D1,
  stage: TableStage = accountsStage,
): boolean {
  const definition = tableStageDefinition(stage);
  const tables = stageTableNames(definition);
  const source = stagePath(work, definition.source);
  const meta = manifest(source);
  checkCleanup(meta.synthetic);
  const d1 = connect?.();
  if (d1) {
    checkWriteTarget(meta, d1);
    checkStageOrder(work, d1, stage);
  }
  const before = d1 && readBaseline(work, d1, stage, tables);
  if (d1 && !before) violation("cleanup", 1, "投入前の件数の控えが必要");
  const batches: string[] = [];
  for (const schema of definition.tables.toReversed()) {
    const keysOnly = schema.events === true;
    const columns = keysOnly ? primaryKey(schema) : tableColumns(schema);
    const tuples = tableRows(source, schema, keysOnly).map((input) => ({
      ...input,
      sql: "(" + input.values.map((value) => literal(value, input)).join(", ") + ")",
    }));
    const guard = schema.cleanupGuard ? " AND " + schema.cleanupGuard : "";
    // NULL の列も比べる表は行の比較に IN ではなく IS を使う。
    const nullable = schema.nullableStrings || schema.nullableIntegers || schema.nullableNumbers;
    const matching = columns.map((column) => schema.table + "." + column).join(", ");
    const values = columns.map((_, index) => "expected.column" + (index + 1)).join(", ");
    batches.push(
      ...statements(
        nullable
          ? `DELETE FROM ${schema.table} WHERE EXISTS (SELECT 1 FROM (VALUES `
          : `DELETE FROM ${schema.table} WHERE (${columns.join(", ")}) IN (VALUES `,
        ", ",
        nullable ? `) AS expected WHERE (${matching}) IS (${values}))${guard};` : `)${guard};`,
        tuples,
      ),
    );
  }
  const name = "cleanup.sql";
  const rebuild = stage === "matches" ? rebuildTallyStatements() : [];
  publishFile(work, definition.output, name, [...batches, ...rebuild].join("\n"), force);
  if (d1 && before) {
    applyStatements(
      d1,
      batches.map((sql, index) => ({ name, sql, line: index + 1 })),
      "replay-safe", // 同じ条件の DELETE で消した行は、次の実行では見つからない。
    );
    if (rebuild.length) applyTallyBatch(d1, rebuild);
    return finishCleanup(work, d1, before, stage, tables);
  }
  return true;
}
