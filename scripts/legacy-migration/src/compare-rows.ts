import { tableColumns } from "./account-tables.ts";
import type { TableSchema, tableRows } from "./account-tables.ts";
import type { D1 } from "./d1.ts";
import type { Row } from "./jsonl.ts";

// JSON のエスケープで最大 6 倍になっても cf の 32 MB に余裕を残す。
const eventReadLimit = 4_000_000;
const parameterLimit = 100;
const encoder = new TextEncoder();

export type TableRows = ReturnType<typeof tableRows>;

export function* compareRows(
  d1: D1,
  schema: TableSchema,
  rows: TableRows,
  key: readonly string[],
  checks: readonly (readonly [string, string])[] = [],
) {
  const selected = [
    ...tableColumns(schema).map((column) => "t." + column),
    ...checks.map(([name, sql]) => `${sql} AS ${name}`),
  ];
  const rowKey = (row: Row) => JSON.stringify(key.map((column) => row[column]));
  const first = key[0]!;
  for (let start = 0; start < rows.length;) {
    let end = start;
    let bytes = 0;
    const keys = new Map<string, number>();
    for (; end < rows.length; end++) {
      const { row } = rows[end]!;
      const value = String(row[first]);
      if (keys.has(value)) continue;
      if (keys.size === parameterLimit) break;
      const size = schema.events ? encoder.encode(String(row.events)).length : 0;
      if (keys.size && bytes + size > eventReadLimit) break;
      keys.set(value, size);
      bytes += size;
    }
    const batch = rows.slice(start, end);
    start = end;
    const params = [...keys.keys()];
    // 想定より大きい棋譜は本文を返さず、照合では違う値として扱う。
    const sql = schema.events
      ? `SELECT t.match_id, CASE WHEN length(CAST(t.events AS BLOB)) <= expected.column2 THEN t.events END AS events FROM (VALUES ${[...keys.values()].map((size) => `(?, ${size})`).join(", ")}) AS expected JOIN match_events t ON t.match_id = expected.column1`
      : `SELECT ${selected.join(", ")} FROM ${schema.table} t WHERE t.${first} IN (${params.map(() => "?").join(", ")})`;
    const actual = d1.query<Row>(sql, params);
    const found = new Map(actual.map((row) => [rowKey(row), row]));
    for (const input of batch) yield { input, actual: found.get(rowKey(input.row)) };
  }
}
