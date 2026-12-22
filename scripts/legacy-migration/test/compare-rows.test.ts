import { Buffer } from "node:buffer";
import { expect, test } from "vitest";
import { compareRows } from "../src/compare-rows.ts";
import type { TableRows } from "../src/compare-rows.ts";
import { connectCf, connectSqlite } from "../src/d1.ts";
import { fakeCf, fakeTarget } from "./fake-cf.ts";
import { emptyDatabase } from "./work.ts";

const schema = {
  table: "example",
  key: "id",
  strings: ["id"],
  nullableStrings: ["text"],
  integers: [],
};

function inputs(data: readonly [string, string | null][]): TableRows {
  return data.map(([id, text], index) => ({
    file: "synthetic.jsonl",
    line: index + 1,
    row: { id, text },
    values: [id, text],
  }));
}

test("照合は JSON の結果が大きくなると束を分け、上限内で全行を返す", () => {
  const db = emptyDatabase();
  db.exec("CREATE TABLE example (id TEXT PRIMARY KEY, text TEXT) STRICT");
  const text = "\u0001".repeat(1_400_000);
  const data = Array.from({ length: 4 }, (_, index): [string, string] => [String(index), text]);
  const insert = db.prepare("INSERT INTO example VALUES (?, ?)");
  for (const row of data) insert.run(...row);
  const { call, requests } = fakeCf(db);
  const d1 = connectCf(fakeTarget, call, { argumentLimit: 120_000 });
  const comparison = { schema, rows: inputs(data), key: ["id"] };
  const results = [...compareRows(d1, [comparison])].map(({ actual }) => actual);
  expect(results.every((row, index) => row?.id === String(index) && row.text === text)).toBe(true);
  expect(
    requests.filter(({ kind }) => kind === "read").map(({ statements }) => statements.length),
  ).toEqual([2, 2]);
  for (const result of call.mock.results)
    expect(Buffer.byteLength(String(result.value))).toBeLessThan(24_000_000);
});

test("引数に合わせて SELECT の束を切り、大きすぎる値は NULL と区別する", () => {
  const db = emptyDatabase();
  db.exec("CREATE TABLE example (id TEXT PRIMARY KEY, text TEXT) STRICT");
  const ids = ["a", "b", "c"].map((char) => char + '"'.repeat(280));
  const data = ids.map((id): [string, null] => [id, null]);
  const insert = db.prepare("INSERT INTO example VALUES (?, ?)");
  for (const id of ids) insert.run(id, "x".repeat(100_000));
  const argumentLimit = 1_100;
  const { call, requests } = fakeCf(db, argumentLimit);
  const d1 = connectCf(fakeTarget, call, { argumentLimit });
  const comparison = { schema, rows: inputs(data), key: ["id"] };
  const results = [...compareRows(d1, [comparison])];
  expect(results.map(({ actual }) => actual)).toEqual(ids.map((id) => ({ id, text: 0 })));
  expect(results).toEqual([...compareRows(connectSqlite(db), [comparison])]);
  expect(
    requests.filter(({ kind }) => kind === "read").map(({ statements }) => statements.length),
  ).toEqual([1, 1, 1]);
});
