import { Buffer } from "node:buffer";
import { expect, test, vi } from "vitest";
import { cfArgumentLimit, connectCf } from "../src/d1.ts";
import { MigrationError } from "../src/errors.ts";
import { applyStatements } from "../src/sql.ts";
import { fakeCf, fakeTarget } from "./fake-cf.ts";
import { emptyDatabase } from "./work.ts";

const sql = "SELECT 1";
const success = JSON.stringify([{ success: true, results: [{ value: 1 }] }]);
function readWithFailure(failure: unknown) {
  const call = vi.fn<
    (
      args: string[],
    ) =>
      | string
      | { stdout: string; stderr: string; status: number | null; error?: { code?: string } }
  >(() => success);
  const wait = vi.fn<(ms: number) => void>();
  const onRetry = vi.fn<() => void>();
  const d1 = connectCf({ local: true }, call, { wait, onRetry });
  if (failure instanceof Error)
    call.mockImplementationOnce(() => {
      throw failure;
    });
  else call.mockReturnValueOnce(failure as ReturnType<typeof call>);
  return { d1, call, wait, onRetry };
}

test.each([
  { status: 1, stderr: "", stdout: "{" },
  { status: null, stderr: "", stdout: "", error: { code: "ETIMEDOUT" } },
  { status: 1, stderr: '{"status":429,"errors":[{"message":"Too Many Requests"}]}', stdout: "" },
  { status: 1, stderr: "APIError\n503 Service Unavailable · HTTP /hidden", stdout: "" },
  { status: 1, stderr: "APIError\n522 · HTTP /hidden", stdout: "" },
  '{"success":false,"errors":[{"message":"D1 is overloaded"}]}',
])("一時的な読み取りの失敗のときだけ同じ引数で流し直す (%j)", (failure) => {
  const { d1, call, wait, onRetry } = readWithFailure(failure);
  expect(d1.query(sql, [])).toEqual([{ value: 1 }]);
  expect(call).toHaveBeenCalledTimes(2);
  expect(call.mock.calls[0]).toEqual(call.mock.calls[1]);
  expect(wait).toHaveBeenCalledWith(1_000);
  expect(onRetry).toHaveBeenCalledTimes(1);
});

test.each([
  {
    status: 1,
    stderr: "No credentials found. Try running: cf auth login synthetic-secret",
    stdout: "",
  },
  { status: 1, stderr: "APIError\n403 Forbidden · HTTP /synthetic-secret", stdout: "" },
  { status: 1, stderr: '{"status":401,"errors":[{"message":"synthetic-secret"}]}', stdout: "" },
  {
    status: 1,
    stderr:
      "APIError\n[7500] no such table: synthetic-secret: SQLITE_ERROR\n500 Internal Server Error",
    stdout: "",
  },
  { status: 1, stderr: "synthetic-secret", stdout: "" },
  { status: null, stderr: "", stdout: "", error: { code: "E2BIG" } },
  '{"success":false,"errors":[{"code":10000,"message":"synthetic-secret"}]}',
  '[{"success":false,"error":"UNIQUE constraint failed: synthetic-secret"}]',
  '[{"success":false,"error":"unclear: synthetic-secret"}]',
  new MigrationError("元の検査で止まる"),
])("認証、SQL、判別できない診断や道具の違反は流し直さない (%j)", (failure) => {
  const { d1, call, wait } = readWithFailure(failure);
  const query = () => d1.query(sql, []);
  expect(query).toThrow(MigrationError);
  expect(call).toHaveBeenCalledTimes(1);
  expect(wait).not.toHaveBeenCalled();
  expect(() => readWithFailure(failure).d1.query(sql, [])).not.toThrow("synthetic-secret");
});

test("書き込みは印がないと流し直さず、印があっても 3 回まで", () => {
  const { d1, call, wait, onRetry } = readWithFailure("");
  call.mockReturnValue("");
  expect(() => d1.execute("UPDATE example SET value = value + 1")).toThrow("一時的な失敗");
  expect(call).toHaveBeenCalledTimes(1);
  expect(() => d1.batch(["UPDATE example SET value = value + 1"])).toThrow("一時的な失敗");
  expect(call).toHaveBeenCalledTimes(2);
  expect(wait).not.toHaveBeenCalled();
  expect(() => d1.batch(["DELETE FROM example WHERE id = 'synthetic'"], "replay-safe")).toThrow(
    "一時的な失敗",
  );
  expect(call).toHaveBeenCalledTimes(6);
  expect(wait.mock.calls).toEqual([[1000], [3000], [9000]]);
  expect(onRetry).toHaveBeenCalledTimes(3);
});

test("読み取りの束は全て SELECT で、応答も文ごとに成功していること", () => {
  const { d1, call, wait } = readWithFailure(
    '[{"success":false,"error":"overloaded"},{"success":false,"error":"syntax error"}]',
  );
  expect(() =>
    d1.queryBatch!([
      { sql, params: [] },
      { sql: "DELETE FROM example", params: [] },
    ]),
  ).toThrow("SELECT");
  expect(() =>
    d1.queryBatch!([
      { sql, params: [] },
      { sql, params: [] },
    ]),
  ).toThrow("SQL の実行");
  expect(call).toHaveBeenCalledTimes(1);
  expect(wait).not.toHaveBeenCalled();
  expect(() =>
    d1.queryBatch!([
      { sql, params: [] },
      { sql, params: [] },
    ]),
  ).toThrow("応答の数");
  expect(() => d1.queryBatch!([{ sql, params: Array<string>(101).fill("x") }])).toThrow(
    "100 個以下",
  );
  expect(() => d1.queryBatch!([{ sql: sql + " ".repeat(90_000), params: [] }])).toThrow(
    "90 KB 以下",
  );
});

test("darwin は 600 KB と、環境と余裕を引いた大きさの小さいほうにする", () => {
  const huge = { TEST_FIXTURE: "棋".repeat(150_000) };
  expect(cfArgumentLimit("darwin", {})).toBe(600_000);
  expect(cfArgumentLimit("darwin", huge)).toBe(
    1024 * 1024 - 32 * 1024 - (Buffer.byteLength("TEST_FIXTURE=" + huge.TEST_FIXTURE) + 9),
  );
});

test("darwin は棋譜 10 文を 1 束にできる大きさの束を作る", () => {
  const env = { TEST_FIXTURE: "棋".repeat(1_000) };
  const mac = 1024 * 1024 - 32 * 1024 - (Buffer.byteLength("TEST_FIXTURE=" + env.TEST_FIXTURE) + 9);
  const linux = cfArgumentLimit("linux", env);
  expect(linux).toBe(120_000);
  for (const [argumentLimit, counts] of [
    [mac, [10]],
    [linux, Array<number>(10).fill(1)],
  ] as const) {
    const db = emptyDatabase();
    db.exec("CREATE TABLE example (value TEXT)");
    const { call, requests } = fakeCf(db, argumentLimit);
    const d1 = connectCf(fakeTarget, call, { argumentLimit });
    const insert = `INSERT INTO example VALUES ('${"x".repeat(89_960)}')`;
    applyStatements(
      d1,
      Array.from({ length: 10 }, () => ({ name: "synthetic.sql", sql: insert })),
    );
    expect(
      requests.filter(({ kind }) => kind === "write").map(({ statements }) => statements.length),
    ).toEqual(counts);
    expect(db.prepare("SELECT COUNT(*) AS total FROM example").get()).toEqual({ total: 10 });
  }
});

test("後ろの文が収まらないときは先頭の文も流さない", () => {
  const call = vi.fn<(args: string[]) => string>();
  const d1 = connectCf({ local: true }, call, { argumentLimit: 100 });
  expect(() =>
    applyStatements(
      d1,
      [
        { name: "first.sql", sql: "DELETE FROM example" },
        { name: "too-long.sql", sql: `DELETE FROM example WHERE value = '${"x".repeat(100)}'` },
      ],
      "replay-safe",
    ),
  ).toThrow("too-long.sql:1");
  expect(call).not.toHaveBeenCalled();
});
