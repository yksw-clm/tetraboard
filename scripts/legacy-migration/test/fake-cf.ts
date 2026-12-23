import { Buffer } from "node:buffer";
import type { DatabaseSync } from "node:sqlite";
import { vi } from "vitest";
import { connectSqlite, defaultArgumentLimit } from "../src/d1.ts";
import type { Select } from "../src/d1.ts";

export const fakeTarget = {
  local: false,
  database: "fictional-db",
  name: "tetraboard-staging-apac",
} as const;

export function fakeCf(database: DatabaseSync, argumentLimit = defaultArgumentLimit) {
  const d1 = connectSqlite(database);
  const lost = new Set<(statements: readonly string[]) => boolean>();
  const partial = new Map<
    (statements: readonly string[]) => number | undefined,
    "lost" | "error"
  >();
  const requests: {
    kind: "get" | "read" | "write";
    statements: Select[];
    flag: string;
    bytes: number;
  }[] = [];
  const call = vi.fn<
    (args: string[]) => string | { status: number; stderr: string; stdout: string }
  >((args) => {
    if (args[1] === "get") {
      requests.push({ kind: "get", statements: [], flag: "", bytes: 0 });
      return JSON.stringify({ name: fakeTarget.name });
    }
    const [flag, argument] = args.slice(-3, -1);
    if (!flag || argument === undefined) throw new Error("引数がない");
    const bytes = Buffer.byteLength(argument);
    if (bytes > argumentLimit) throw new Error("引数が長すぎる");
    const statements: Select[] =
      flag === "--batch"
        ? (JSON.parse(argument) as Select[])
        : flag === "--body"
          ? [JSON.parse(argument) as Select]
          : [{ sql: argument, params: [] }];
    const read = statements.every(({ sql }) => sql.startsWith("SELECT "));
    requests.push({ kind: read ? "read" : "write", statements, flag, bytes });
    if (read) {
      return JSON.stringify(
        statements.map(({ sql, params }) => {
          const results = d1.query<Record<string, unknown>>(sql, params ?? []);
          if (args[1] !== "raw") return { success: true, results };
          const columns = Object.keys(results[0] ?? {});
          return {
            success: true,
            results: { columns, rows: results.map((row) => Object.values(row)) },
          };
        }),
      );
    }
    const sql = statements.map((entry) => entry.sql);
    for (const [prefix, failure] of partial) {
      const count = prefix(sql);
      if (count === undefined) continue;
      partial.delete(prefix);
      d1.batch(sql.slice(0, count));
      return { status: 1, stderr: failure === "error" ? "D1_ERROR" : "", stdout: "" };
    }
    if (flag === "--batch" || flag === "--body") d1.atomic(sql);
    else d1.execute(sql[0]!);
    for (const predicate of lost) {
      if (predicate(sql)) {
        lost.delete(predicate);
        // SQLite が書き込んだあと、cf の応答を失う。
        return { status: 1, stderr: "", stdout: "" };
      }
    }
    return JSON.stringify(sql.map(() => ({ success: true, results: [] })));
  });
  return { call, requests, lost, partial };
}
