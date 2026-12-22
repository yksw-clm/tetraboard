import { spawnSync } from "node:child_process";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { assertSelect } from "./export.ts";
import { violation } from "./errors.ts";
import { object } from "./jsonl.ts";
import { repository } from "./paths.ts";

export interface D1 {
  readonly remoteName?: string;
  readonly remoteId?: string;
  execute(sql: string): void;
  query<T>(sql: string, params: readonly string[]): T[];
}

export interface BatchD1 extends D1 {
  batch(statements: readonly string[]): void;
}

export type Destination = { local: true } | { local: false; database: string; name: string };
export type CfRun = (args: string[]) => string;

const web = join(repository, "apps/web");
const localId = "00000000-0000-4000-8000-000000000008";

export function runCf(
  args: string[],
  resource = "D1",
  encoding: "utf8" | "latin1" = "utf8",
  env?: Record<string, string | undefined>,
): string {
  const result = spawnSync(join(web, "node_modules/.bin/cf"), args, {
    cwd: web,
    encoding,
    ...(env && { env }),
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 32 * 1024 * 1024,
  });
  if (result.error || result.status !== 0) violation(resource, 1, "cf の実行に成功すること");
  return result.stdout;
}

function cfJson(call: CfRun, args: string[]): unknown {
  try {
    return JSON.parse(call([...args, "--quiet"]));
  } catch {
    violation("D1", 1, "cf の応答を読めること");
  }
}

export function connectCf(destination: Destination, call: CfRun = runCf): BatchD1 {
  let args: string[];
  if (destination.local) {
    // cf 1.1 のローカル D1 は query の代わりに raw を実装する。
    args = ["d1", "raw", localId, "--local", "--persist-to", join(web, ".cloudflare/state")];
  } else {
    // cf は --local がない場合にリモートへ接続する。
    const database = cfJson(call, ["d1", "get", destination.database]);
    if (!object(database) || database.name !== destination.name) {
      violation("D1", 1, "--database-name が D1 の名前と一致すること");
    }
    args = ["d1", "query", destination.database];
  }

  function statement(sql: string, params: readonly string[] = []) {
    const options = params.length ? ["--body", JSON.stringify({ sql, params })] : ["--sql", sql];
    const response = cfJson(call, [...args, ...options]);
    const result: unknown =
      Array.isArray(response) && response.length === 1 ? response[0] : undefined;
    if (!object(result) || result.success !== true) violation("D1", 1, "SQL の実行に成功すること");
    return result.results;
  }

  return {
    ...(destination.local ? {} : { remoteName: destination.name, remoteId: destination.database }),
    execute(sql) {
      statement(sql);
    },
    batch(statements) {
      const batch = JSON.stringify(statements.map((sql) => ({ sql })));
      const response = cfJson(call, [...args, "--batch", batch]);
      if (
        !Array.isArray(response) ||
        response.length !== statements.length ||
        !response.every((result) => object(result) && result.success === true)
      ) {
        violation("D1", 1, "SQL の一括実行に成功すること");
      }
    },
    query<T>(sql: string, params: readonly string[]): T[] {
      assertSelect(sql);
      const result = statement(sql, params);
      if (Array.isArray(result) && result.every(object)) return result as T[];
      if (
        destination.local &&
        object(result) &&
        Array.isArray(result.columns) &&
        Array.isArray(result.rows)
      ) {
        const columns: unknown[] = result.columns;
        const rows: unknown[] = result.rows;
        if (
          columns.every((column) => typeof column === "string") &&
          rows.every((row): row is unknown[] => Array.isArray(row) && row.length === columns.length)
        ) {
          return rows.map((row) =>
            Object.fromEntries(columns.map((column, index) => [column, row[index]])),
          ) as T[];
        }
      }
      violation("D1", 1, "SQL の結果を読めること");
    },
  };
}

export function connectSqlite(database: DatabaseSync): BatchD1 {
  return {
    execute(sql) {
      database.exec(sql);
    },
    batch(statements) {
      database.exec("BEGIN");
      try {
        for (const sql of statements) database.exec(sql);
        database.exec("COMMIT");
      } catch (error) {
        database.exec("ROLLBACK");
        throw error;
      }
    },
    query<T>(sql: string, params: readonly string[]): T[] {
      assertSelect(sql);
      return database.prepare(sql).all(...params) as T[];
    },
  };
}
