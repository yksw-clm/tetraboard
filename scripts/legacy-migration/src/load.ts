import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { accountTables, tableColumns, tableRows } from "./account-tables.ts";
import { checkStageOrder } from "./baseline.ts";
import { checkWriteTarget } from "./guards.ts";
import { manifest } from "./jsonl.ts";
import { preflight } from "./preflight.ts";
import type { D1 } from "./d1.ts";
import { publishStage, stagePath } from "./paths.ts";
import { applyStatements, literal, statements } from "./sql.ts";

export async function load(
  work: string,
  force: boolean,
  connect?: () => D1,
  requireEmpty = false,
): Promise<ReturnType<typeof preflight>> {
  const source = stagePath(work, "convert");
  const { synthetic } = manifest(source);
  const d1 = connect?.();
  if (d1) {
    checkWriteTarget(synthetic, d1.remoteName);
    checkStageOrder(work, d1);
  }
  const rows = new Map(accountTables.map((schema) => [schema.table, tableRows(source, schema)]));
  const files: { name: string; sql: string }[] = [];
  await publishStage(work, "load", force, (directory) => {
    for (const schema of accountTables) {
      const { table } = schema;
      const columns = tableColumns(schema).join(", ");
      const tuples = (rows.get(table) ?? []).map((input) => ({
        ...input,
        sql: "(" + input.values.map((value) => literal(value, input)).join(", ") + ")",
      }));
      for (const sql of statements(
        `INSERT INTO ${table} (${columns}) VALUES `,
        ", ",
        " ON CONFLICT DO NOTHING;",
        tuples,
      )) {
        const name = String(files.length + 1).padStart(4, "0") + `-${table}.sql`;
        writeFileSync(join(directory, name), sql, { mode: 0o600 });
        files.push({ name, sql });
      }
    }
  });
  if (d1) {
    const result = preflight(work, d1, rows, requireEmpty);
    if (result !== "ok") return result;
    applyStatements(d1, files);
  }
  return "ok";
}
