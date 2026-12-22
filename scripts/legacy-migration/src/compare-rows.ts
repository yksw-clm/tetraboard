import { Buffer } from "node:buffer";
import { tableColumns } from "./account-tables.ts";
import type { TableSchema, tableRows } from "./account-tables.ts";
import { batchStatementLimit, defaultArgumentLimit, parameterLimit } from "./d1.ts";
import type { D1, Select } from "./d1.ts";
import { violation } from "./errors.ts";
import type { Row } from "./jsonl.ts";

// JSON のエスケープは最大 6 倍。1 文の結果を約 2 MB、束全体を約 4 MB 分に抑え、
// JSON の列名や整形、文ごとのメタデータを含めても cf の 32 MiB と D1 の 50 MB に余裕を残す。
const resultLimit = 24_000_000;
const selectResultLimit = resultLimit / 2;
const resultOverhead = 4_096;

export type TableRows = ReturnType<typeof tableRows>;
type Page = { inputs: TableRows; select: Select; resultBytes: number };
export type Comparison = {
  schema: TableSchema;
  rows: TableRows;
  key: readonly string[];
  checks?: readonly (readonly [string, string])[];
};

function* selectPages(
  { schema, rows, key, checks = [] }: Comparison,
  argumentLimit: number,
): Generator<Page> {
  const columns = tableColumns(schema);
  const text = [...schema.strings, ...(schema.nullableStrings ?? [])];
  const nonKeyText = text.filter((column) => !key.includes(column));
  const length = nonKeyText
    .map((column) => `COALESCE(length(CAST(t.${column} AS BLOB)), 0)`)
    .join(" + ");
  // 一意な鍵の全列で結び、結果は入力の鍵ごとに最大 1 行にする。余分に大きい文字列は
  // 本文を返さず、期待する文字列や NULL と一致しない数値にする。棋譜は従来どおり NULL を返す。
  const selected = [
    ...columns.map((column) =>
      nonKeyText.includes(column)
        ? `CASE WHEN ${length} <= expected.column${key.length + 1} THEN t.${column} ELSE ${schema.events ? "NULL" : "0"} END AS ${column}`
        : "t." + column,
    ),
    ...checks.map(([name, sql]) => `${sql} AS ${name}`),
  ];
  const prefix = `SELECT ${selected.join(", ")} FROM (VALUES `;
  const suffix = `) AS expected JOIN ${schema.table} t ON ${key.map((column, index) => `t.${column} = expected.column${index + 1}`).join(" AND ")}`;
  const placeholders = key.map(() => "?").join(", ");
  const rowOverhead =
    16 +
    [...columns, ...checks.map(([name]) => name)].reduce(
      (size, name) => size + Buffer.byteLength(name) + 48,
      0,
    );
  const baseBytes = Buffer.byteLength(JSON.stringify({ sql: prefix + suffix, params: [] }));
  for (let start = 0; start < rows.length;) {
    let end = start;
    let argumentBytes = baseBytes;
    let resultBytes = resultOverhead;
    const keys = new Set<string>();
    const params: string[] = [];
    const tuples: string[] = [];
    for (; end < rows.length; end++) {
      const { row, file, line } = rows[end]!;
      const values = key.map((column) => String(row[column]));
      const id = JSON.stringify(values);
      if (keys.has(id)) continue;
      if (params.length + values.length > parameterLimit) break;
      const textBytes = (names: readonly string[]) =>
        names.reduce(
          (size, name) => size + (typeof row[name] === "string" ? Buffer.byteLength(row[name]) : 0),
          0,
        );
      const tuple = `(${placeholders}, ${textBytes(nonKeyText)})`;
      // VALUES と params 内の区切りを含めて見積もる。
      const requestSize = Buffer.byteLength(id) + tuple.length + 2;
      const resultSize = 6 * textBytes(text) + rowOverhead;
      if (
        argumentBytes + requestSize > argumentLimit ||
        resultBytes + resultSize > selectResultLimit
      ) {
        if (keys.size) break;
        violation(file, line, "照合の引数と結果が 1 回の読み取りの上限に収まること");
      }
      keys.add(id);
      params.push(...values);
      tuples.push(tuple);
      argumentBytes += requestSize;
      resultBytes += resultSize;
    }
    yield {
      inputs: rows.slice(start, end),
      select: { sql: prefix + tuples.join(", ") + suffix, params },
      resultBytes,
    };
    start = end;
  }
}

export function* compareRows<T extends Comparison>(d1: D1, comparisons: Iterable<T>) {
  const argumentLimit = d1.argumentLimit ?? defaultArgumentLimit;
  type BatchPage = Page & { comparison: T };
  function* matches({ inputs, comparison }: BatchPage, actual: Row[]) {
    const rowKey = (row: Row) => JSON.stringify(comparison.key.map((column) => row[column]));
    const found = new Map(actual.map((row) => [rowKey(row), row]));
    for (const input of inputs) yield { comparison, input, actual: found.get(rowKey(input.row)) };
  }

  function* pages(): Generator<BatchPage> {
    for (const comparison of comparisons)
      for (const page of selectPages(comparison, argumentLimit)) yield { ...page, comparison };
  }

  let batch: BatchPage[] = [];
  let argumentBytes = 2;
  let resultBytes = 0;
  function* flush() {
    if (!batch.length) return;
    const selects = batch.map(({ select }) => select);
    const actual =
      batch.length > 1 && d1.queryBatch
        ? d1.queryBatch<Row>(selects)
        : selects.map(({ sql, params }) => d1.query<Row>(sql, params));
    for (const [index, page] of batch.entries()) yield* matches(page, actual[index]!);
    batch = [];
    argumentBytes = 2;
    resultBytes = 0;
  }

  for (const page of pages()) {
    const size = Buffer.byteLength(JSON.stringify(page.select));
    if (
      !d1.queryBatch ||
      batch.length === batchStatementLimit ||
      argumentBytes + size + (batch.length ? 1 : 0) > argumentLimit ||
      resultBytes + page.resultBytes > resultLimit
    )
      yield* flush();
    batch.push(page);
    argumentBytes += size + (batch.length > 1 ? 1 : 0);
    resultBytes += page.resultBytes;
  }
  yield* flush();
}
