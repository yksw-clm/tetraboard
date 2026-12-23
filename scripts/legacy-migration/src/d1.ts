import { spawnSync } from "node:child_process";
import { Buffer } from "node:buffer";
import { join } from "node:path";
import process from "node:process";
import type { DatabaseSync } from "node:sqlite";
import { stripVTControlCharacters } from "node:util";
import { assertSelect } from "./export.ts";
import { violation } from "./errors.ts";
import { object } from "./jsonl.ts";
import { repository } from "./paths.ts";

type Replay = "replay-safe";
export type Select = { sql: string; params: readonly string[] };

export interface D1 {
  // 手元の D1 だけが true を持つ。持たないものはリモートとして扱う。
  readonly local?: true;
  readonly remoteName?: string;
  readonly remoteId?: string;
  readonly argumentLimit?: number;
  execute(sql: string, replay?: Replay): void;
  query<T>(sql: string, params: readonly string[]): T[];
  queryBatch?<T>(statements: readonly Select[]): T[][];
}

export interface BatchD1 extends D1 {
  batch(statements: readonly string[], replay?: Replay): void;
  atomic(statements: readonly string[], replay?: Replay): void;
}

export type Destination = { local: true } | { local: false; database: string; name: string };
export type CfRun = (args: string[]) => string;

const web = join(repository, "apps/web");
const localId = "00000000-0000-4000-8000-000000000008";
// Linux の単一引数は 128 KiB まで。その他の OS でも従来の上限を使う。
export const defaultArgumentLimit = 120_000;
export const darwinArgumentCap = 600_000;
// リハーサルで書き込みは 1 文あたり数 ms。macOS の引数 600 KB には 90 KB 近い文が 6 文入る。
// 短い文も無制限には束ねず、1 回の要求と流し直しの範囲を抑える。
export const batchStatementLimit = 24;
export const sqlByteLimit = 90_000;
export const parameterLimit = 100;

export function cfArgumentLimit(platform = process.platform, env = process.env): number {
  if (platform !== "darwin") return defaultArgumentLimit;
  const envBytes = Object.entries(env).reduce(
    (bytes, [name, value]) =>
      bytes + (value === undefined ? 0 : Buffer.byteLength(name + "=" + value) + 1 + 8),
    0,
  );
  // macOS の ARG_MAX は 1 MiB。環境に加え、実行パス、固定の引数、cf の起動にも 32 KiB 残す。
  // ただし引数が 900 KB ほどを超えると、cf（Node.js）が起動の直後にスタックの上限で落ちた
  // （ステージングでの測定。850 KB は通り、920 KB から落ちた）。落ちる手前から 3 割ほど離す。
  return Math.min(darwinArgumentCap, 1024 * 1024 - 32 * 1024 - envBytes);
}

function spawnCf(
  args: string[],
  encoding: "utf8" | "latin1",
  env?: Record<string, string | undefined>,
  timeout?: number,
) {
  return spawnSync(join(web, "node_modules/.bin/cf"), args, {
    cwd: web,
    encoding,
    ...(env && { env }),
    ...(timeout && { timeout }),
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 32 * 1024 * 1024,
  });
}

export function runCf(
  args: string[],
  resource = "D1",
  encoding: "utf8" | "latin1" = "utf8",
  env?: Record<string, string | undefined>,
): string {
  const result = spawnCf(args, encoding, env);
  if (result.error || result.status !== 0) violation(resource, 1, "cf の実行に成功すること");
  return result.stdout;
}

function jsonResponse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

class TemporaryCfError extends Error {}
function temporaryFailure(): never {
  throw new TemporaryCfError("cf の一時的な失敗");
}

function checkCfFailure(response: unknown, diagnostic = ""): void {
  const envelope = object(response) ? response : undefined;
  const errors = envelope?.errors;
  const status = envelope?.status ?? envelope?.statusCode;
  const authError =
    Array.isArray(errors) &&
    errors.some(
      (error) => object(error) && [9109, 10000, 10001].some((code) => error.code === code),
    );
  const messages = Array.isArray(errors)
    ? errors.flatMap((error) =>
        typeof error === "string"
          ? [error]
          : object(error) && typeof error.message === "string"
            ? [error.message]
            : [],
      )
    : [];
  if (typeof envelope?.error === "string") messages.push(envelope.error);
  if (typeof envelope?.message === "string") messages.push(envelope.message);
  const details = [diagnostic, ...messages].join("\n");
  // cf は 429 を JSON で、ほかの API エラーを HTTP 状態と診断文で返す。
  if (
    status === 401 ||
    status === 403 ||
    authError ||
    /\b(?:401 Unauthorized|403 Forbidden|authentication|unauthorized|forbidden|invalid (?:api |access )?token|not logged in|cf auth login|no credentials|api token permissions)\b/iu.test(
      details,
    )
  )
    violation("D1", 1, "cf の認証と D1 の権限を確かめる");
  // D1 のエラーが 5xx に包まれていても、SQL の誤りが明らかなら止める。
  if (
    /\b(?:syntax error|SQLITE_(?:ERROR|CONSTRAINT|MISMATCH|TOOBIG|RANGE)|no such (?:table|column|function)|constraint failed|incomplete input|too many sql variables|D1_EXEC_ERROR)\b/iu.test(
      details,
    )
  )
    violation("D1", 1, "SQL の実行に成功すること");
  if (
    /\b(?:overloaded|timed? out|timeout(?:error)?|ECONNRESET|ETIMEDOUT|fetch failed)\b/iu.test(
      details,
    )
  )
    temporaryFailure();
  if (/\bD1_ERROR\b/iu.test(details)) violation("D1", 1, "D1 が SQL のエラーを返した");
  if (
    status === 429 ||
    (typeof status === "number" && status >= 500 && status < 600) ||
    /\b(?:429 Too Many Requests|5\d\d (?:Internal Server Error|Bad Gateway|Service Unavailable|Gateway Timeout)|5\d\d\s+·\s+HTTP)\b/iu.test(
      details,
    )
  )
    temporaryFailure();
  if (
    (Array.isArray(errors) && errors.length) ||
    envelope?.success === false ||
    envelope?.error ||
    diagnostic.trim()
  )
    violation("D1", 1, "cf の応答で失敗が報告された");
}

type CfProcess = {
  stdout: string;
  stderr: string;
  status: number | null;
  error?: { code?: string } | undefined;
};

function cfOutput(result: string | CfProcess): string {
  if (typeof result === "string") return result;
  if (result.error?.code === "ETIMEDOUT") temporaryFailure();
  if (result.error) violation("D1", 1, "cf を起動して応答を受け取れること");
  if (result.status !== 0) {
    const stderr = stripVTControlCharacters(result.stderr);
    const response = jsonResponse(stderr);
    checkCfFailure(response, response === undefined ? stderr : "");
    const stdout = jsonResponse(result.stdout);
    checkCfFailure(stdout);
    // 診断のない異常終了では応答だけを失った可能性がある。
    if (!stderr.trim() && stdout === undefined) temporaryFailure();
    violation("D1", 1, "cf の実行に成功すること");
  }
  return result.stdout;
}

// 短い混雑が過ぎるのを待ち、障害が続いても 3 回で止める。
const retryDelays = [1_000, 3_000, 9_000];

type CfOptions = {
  argumentLimit?: number;
  wait?: (ms: number) => void;
  onRetry?: () => void;
};

function checkSelect({ sql, params }: Select) {
  assertSelect(sql);
  if (Buffer.byteLength(sql) > sqlByteLimit || params.length > parameterLimit)
    violation("SQL", 1, "1 文は 90 KB 以下、変数は 100 個以下");
}

export function connectCf(
  destination: Destination,
  // API の 30 秒に cf の起動と認証に使う時間を足す。
  call: (args: string[]) => string | CfProcess = (args) => spawnCf(args, "utf8", undefined, 45_000),
  options: CfOptions = {},
): BatchD1 {
  const argumentLimit = options.argumentLimit ?? cfArgumentLimit();
  const wait =
    options.wait ??
    ((ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms));

  function cfJson(args: string[], replay: boolean): unknown {
    for (let attempt = 0; ; attempt++) {
      try {
        const response = jsonResponse(cfOutput(call([...args, "--quiet"])));
        if (response === undefined) temporaryFailure();
        checkCfFailure(response);
        if (Array.isArray(response)) {
          // 失敗した文が一つでも恒久的なら、束全体を流し直さない。
          let temporary = false;
          for (const entry of response) {
            try {
              checkCfFailure(entry);
            } catch (error) {
              if (!(error instanceof TemporaryCfError)) throw error;
              temporary = true;
            }
          }
          if (temporary) temporaryFailure();
        }
        return response;
      } catch (error) {
        if (!(error instanceof TemporaryCfError)) throw error;
        const delay = retryDelays[attempt];
        if (!replay || delay === undefined) violation("D1", 1, "cf の一時的な失敗で止まった");
        wait(delay);
        options.onRetry?.();
      }
    }
  }

  let args: string[];
  if (destination.local) {
    // cf 1.1 のローカル D1 は query の代わりに raw を実装する。
    args = ["d1", "raw", localId, "--local", "--persist-to", join(web, ".cloudflare/state")];
  } else {
    // cf は --local がない場合にリモートへ接続する。
    const database = cfJson(["d1", "get", destination.database], true);
    if (!object(database) || database.name !== destination.name) {
      violation("D1", 1, "--database-name が D1 の名前と一致すること");
    }
    args = ["d1", "query", destination.database];
  }

  function request(flag: string, argument: string, count: number, replay: boolean): unknown[] {
    if (Buffer.byteLength(argument) > argumentLimit)
      violation("D1", 1, "cf の引数の上限に収まること");
    const response = cfJson([...args, flag, argument], replay);
    if (!Array.isArray(response) || response.length !== count)
      violation("D1", 1, "SQL の応答の数が文の数と一致すること");
    return response.map((result: unknown) => {
      if (!object(result) || result.success !== true)
        violation("D1", 1, "SQL の実行に成功すること");
      return result.results;
    });
  }

  function rows<T>(result: unknown): T[] {
    if (Array.isArray(result) && result.every(object)) return result as T[];
    if (
      destination.local &&
      object(result) &&
      Array.isArray(result.columns) &&
      Array.isArray(result.rows)
    ) {
      const columns: unknown[] = result.columns;
      const values: unknown[] = result.rows;
      if (
        columns.every((column) => typeof column === "string") &&
        values.every((row): row is unknown[] => Array.isArray(row) && row.length === columns.length)
      ) {
        return values.map((row) =>
          Object.fromEntries(columns.map((column, index) => [column, row[index]])),
        ) as T[];
      }
    }
    violation("D1", 1, "SQL の結果を読めること");
  }

  return {
    ...(destination.local
      ? { local: true as const }
      : { remoteName: destination.name, remoteId: destination.database }),
    argumentLimit,
    execute(sql, replay) {
      request("--sql", sql, 1, replay === "replay-safe");
    },
    batch(statements, replay) {
      request(
        "--batch",
        JSON.stringify(statements.map((sql) => ({ sql }))),
        statements.length,
        replay === "replay-safe",
      );
    },
    atomic(statements, replay) {
      // SQL を 1 つのクエリにまとめ、文の途中までを流し直すことがないようにする。
      request(
        "--body",
        JSON.stringify({ sql: statements.join("\n") }),
        1,
        replay === "replay-safe",
      );
    },
    query<T>(sql: string, params: readonly string[]): T[] {
      checkSelect({ sql, params });
      const results = params.length
        ? request("--body", JSON.stringify({ sql, params }), 1, true)
        : request("--sql", sql, 1, true);
      return rows<T>(results[0]);
    },
    queryBatch<T>(statements: readonly Select[]): T[][] {
      statements.forEach(checkSelect);
      return request("--batch", JSON.stringify(statements), statements.length, true).map(rows<T>);
    },
  };
}

export function connectSqlite(database: DatabaseSync): BatchD1 {
  function batch(statements: readonly string[]) {
    database.exec("BEGIN");
    try {
      for (const sql of statements) database.exec(sql);
      database.exec("COMMIT");
    } catch (error) {
      database.exec("ROLLBACK");
      throw error;
    }
  }
  return {
    local: true,
    execute(sql) {
      database.exec(sql);
    },
    batch,
    atomic: batch,
    query<T>(sql: string, params: readonly string[]): T[] {
      assertSelect(sql);
      return database.prepare(sql).all(...params) as T[];
    },
  };
}
