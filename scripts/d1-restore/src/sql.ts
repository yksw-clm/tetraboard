import { Buffer } from "node:buffer";
import { defaultArgumentLimit, sqlByteLimit, type D1 } from "../../legacy-migration/src/d1.ts";
import { violation } from "../../legacy-migration/src/errors.ts";
import { statements } from "../../legacy-migration/src/sql.ts";

type Value = string | number | null;
export type Row = Record<string, Value>;

export function literal(value: Value): string {
  if (value === null) return "NULL";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("数値が正しくありません");
    return String(value);
  }
  return "'" + value.replaceAll("'", "''").replaceAll("\0", "' || char(0) || '") + "'";
}

export function quote(name: string) {
  return '"' + name.replaceAll('"', '""') + '"';
}

export function key(row: Row, columns: string[]): Value[] {
  return columns.map((column) => row[column]!);
}

// cf に渡すときに JSON がもう一度エスケープされる。
export function lookup(
  target: D1,
  table: string,
  columns: string[],
  keys: Value[][],
  select = "t.*",
): Row[] {
  const condition = columns
    .map((column, i) => `t.${quote(column)} IS json_extract(k.value, '$[${i}]')`)
    .join(" AND ");
  const sql = `SELECT ${select} FROM json_each(?) AS k CROSS JOIN ${quote(table)} AS t WHERE ${condition}`;
  const limit = Math.min(
    sqlByteLimit,
    (target.argumentLimit ?? defaultArgumentLimit) -
      Buffer.byteLength(JSON.stringify({ sql, params: ["[]"] })),
  );
  const result: Row[] = [];
  let parts: string[] = [];
  let bytes = 0;
  function flush() {
    if (parts.length)
      for (const row of target.query<Row>(sql, ["[" + parts.join(",") + "]"])) result.push(row);
    parts = [];
    bytes = 0;
  }
  for (const values of keys) {
    const part = JSON.stringify(values);
    const size = Buffer.byteLength(JSON.stringify(part)) - 1;
    if (size > limit) violation(table, 1, "キーが引数の上限を超える");
    if (bytes + size > limit) flush();
    parts.push(part);
    bytes += size;
  }
  flush();
  return result;
}

export function inserts(table: string, rows: Row[], guard = "") {
  if (!rows.length) return [];
  const columns = Object.keys(rows[0]!).filter((c) => table !== "notifications" || c !== "id");
  const names = columns.map(quote).join(",");
  const insert = `INSERT INTO ${quote(table)} (${names}) `;
  const prefix = guard ? `WITH incoming (${names}) AS (VALUES ` : insert + "VALUES ";
  const suffix = guard ? `) ${insert}SELECT * FROM incoming AS i WHERE ${guard}` : "";
  return statements(
    prefix,
    ",",
    suffix,
    rows.map((row, index) => ({
      file: table,
      line: index + 1,
      sql: "(" + key(row, columns).map(literal).join(",") + ")",
    })),
  );
}
