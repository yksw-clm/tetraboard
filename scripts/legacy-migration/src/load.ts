import { tallyStatements } from "@tetraboard/match-tallies";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { tableColumns, tableRows } from "./account-tables.ts";
import { checkStageOrder } from "./baseline.ts";
import { checkWriteTarget } from "./guards.ts";
import { json, manifest, stringField } from "./jsonl.ts";
import type { TableRows } from "./compare-rows.ts";
import { preflight } from "./preflight.ts";
import type { D1 } from "./d1.ts";
import { publishFile, publishStage, stagePath } from "./paths.ts";
import {
  applyStatements,
  applyTallyBatch,
  literal,
  matchEventStatements,
  matchEventUpsert,
  statementLimit,
  statements,
} from "./sql.ts";

import { violation } from "./errors.ts";
import { accountsStage, tableStageDefinition } from "./stages.ts";
import type { ConversionOptions, TableStage } from "./stages.ts";

import { conversionItems } from "./verify/match-report.ts";

function eventStatements(rows: TableRows): string[] {
  const prefix = "INSERT INTO match_events (match_id, events) VALUES ";
  const suffix = matchEventUpsert;
  const encoder = new TextEncoder();
  const overhead = encoder.encode(prefix + suffix + "\n").length;
  const output: string[] = [];
  let small: (TableRows[number] & { sql: string })[] = [];
  for (const input of rows) {
    const id = stringField(input, "match_id");
    const events = stringField(input, "events");
    const sql = `(${literal(id, input)}, ${literal(events, input)})`;
    if (overhead + encoder.encode(sql).length <= statementLimit) {
      small.push({ ...input, sql });
      continue;
    }
    output.push(...statements(prefix, ", ", suffix, small));
    small = [];
    output.push(...matchEventStatements(id, events, input));
  }
  output.push(...statements(prefix, ", ", suffix, small));
  return output;
}

export async function load(
  work: string,
  force: boolean,
  connect?: () => D1,
  requireEmpty = false,
  stage: TableStage = accountsStage,
  options: ConversionOptions = {},
): Promise<ReturnType<typeof preflight>> {
  const definition = tableStageDefinition(stage);
  if (options.acceptRatingMismatch !== undefined && !definition.conversionChecks)
    violation("--accept-rating-mismatch", 1, "対局の段で使う");
  const source = stagePath(work, definition.source);
  const meta = manifest(source);
  const d1 = connect?.();
  if (d1) {
    checkWriteTarget(meta, d1);
    checkStageOrder(work, d1, stage);
  }
  const rows = new Map(
    definition.tables.map((schema) => [schema.table, tableRows(source, schema)]),
  );
  const checks =
    definition.conversionChecks?.(
      work,
      new Map([...rows].map(([table, values]) => [table, values.length])),
      options.acceptRatingMismatch,
    ) ?? {};
  const blocked = Object.values(checks).some(({ different }) => different !== 0);
  if (definition.conversionChecks && (blocked || !d1))
    publishFile(
      work,
      "reports",
      `preflight${definition.reportSuffix}.json`,
      json({ conversion: checks }),
      true,
    );
  if (blocked) {
    violation(
      definition.source + ".json",
      1,
      `投入を止める（${conversionItems(checks).join("、")}）。reports/preflight${definition.reportSuffix}.json を見る`,
    );
  }
  options.printItems?.(conversionItems(checks));
  const files: { name: string; sql: string }[] = [];
  await publishStage(work, definition.output, force, (directory) => {
    for (const schema of definition.tables) {
      const { table } = schema;
      const columns = tableColumns(schema).join(", ");
      const expected = rows.get(table) ?? [];
      const sqls = schema.events
        ? eventStatements(expected)
        : statements(
            `INSERT INTO ${table} (${columns}) VALUES `,
            ", ",
            " ON CONFLICT DO NOTHING;",
            expected.map((input) => ({
              ...input,
              sql: "(" + input.values.map((value) => literal(value, input)).join(", ") + ")",
            })),
          );
      for (const sql of sqls) {
        const name = String(files.length + 1).padStart(4, "0") + `-${table}.sql`;
        writeFileSync(join(directory, name), sql, { mode: 0o600 });
        files.push({ name, sql });
      }
    }
    if (stage === "matches") {
      writeFileSync(join(directory, "tallies.sql"), tallyStatements("all").join("\n"), {
        mode: 0o600,
      });
    }
  });
  if (d1) {
    const result = preflight(work, d1, rows, requireEmpty, stage, checks);
    if (result !== "ok") return result;
    // 重複を無視する INSERT と、先頭を置き直す upsert、長さを確かめる UPDATE は流し直せる。
    applyStatements(d1, files, "replay-safe");
    if (stage === "matches") applyTallyBatch(d1, tallyStatements("all"));
  }
  return "ok";
}
