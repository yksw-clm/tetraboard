import process from "node:process";
import { MigrationError, violation } from "./errors.ts";
import { databaseFingerprint } from "./guards.ts";
import { object } from "./jsonl.ts";
import type { Row } from "./jsonl.ts";
import { legacyTables, writeLegacyManifest, writeLegacyRows } from "./legacy.ts";
import { publishStage } from "./paths.ts";
import { isoTime } from "./time.ts";

export function assertSelect(sql: string): void {
  if (!/^SELECT\s/iu.test(sql) || sql.includes(";"))
    violation("SQL", 1, "固定の SELECT だけを使う");
}

export type Environment = Record<string, string | undefined>;

// D1 の誤りの文面は、引用符の中を伏せ、長さを切ってから持つ。行の値を残さないため。
export function redactedDetail(messages: readonly string[]): string {
  return messages
    .map((message) =>
      message
        .replace(/'(?:[^']|'')*'?|"(?:[^"]|"")*"?|`[^`]*`?/gu, "?")
        .replace(/\s+/gu, " ")
        .trim(),
    )
    .filter(Boolean)
    .join(" / ")
    .slice(0, 200);
}

// 旧版の D1 が失敗を返したときの誤り。message は端末に出すので番号だけにし、文面は detail に分ける。
export class LegacyQueryError extends MigrationError {
  constructor(
    readonly codes: readonly number[],
    readonly detail: string,
  ) {
    super(
      `Cloudflare: ${codes.join(", ")}${codes.includes(10000) ? "（トークンの権限が足りない）" : ""}`,
    );
  }
}

export function legacyQuery(env: Environment, fetcher: typeof fetch, command: string) {
  const {
    LEGACY_CF_ACCOUNT_ID: account,
    LEGACY_D1_DATABASE_ID: database,
    LEGACY_D1_TOKEN: token,
  } = env;
  if (!account || !database || !token) violation(command, 1, "環境変数をそろえる");
  const url = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(account)}/d1/database/${encodeURIComponent(database)}/query`;
  return async (sql: string, params: (string | number)[] = []): Promise<Row[]> => {
    assertSelect(sql);
    let response: Response;
    let payload: unknown;
    try {
      response = await fetcher(url, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ sql, params }),
        signal: AbortSignal.timeout(30_000),
        redirect: "error",
      });
      payload = await response.json().catch(() => undefined);
    } catch {
      violation(command, 1, "Cloudflare に接続できること");
    }

    if (!response.ok || (object(payload) && payload.success === false)) {
      const errors = object(payload) && Array.isArray(payload.errors) ? payload.errors : [];
      const codes = errors
        .map((error: unknown) => (object(error) ? error.code : undefined))
        .filter((code): code is number => typeof code === "number" && Number.isSafeInteger(code));
      if (!codes.length) violation(command, 1, "Cloudflare の応答が失敗");
      const messages = errors
        .map((error: unknown) => (object(error) ? error.message : undefined))
        .filter((message): message is string => typeof message === "string");
      throw new LegacyQueryError(codes, redactedDetail(messages));
    }
    const result: unknown =
      object(payload) && Array.isArray(payload.result) ? payload.result[0] : undefined;
    if (
      !object(payload) ||
      payload.success !== true ||
      !object(result) ||
      result.success !== true ||
      !Array.isArray(result.results) ||
      !result.results.every(object)
    ) {
      violation(command, 1, "Cloudflare の応答の形");
    }
    return result.results;
  };
}

export async function checkLegacyColumns(
  query: ReturnType<typeof legacyQuery>,
  tables: readonly { table: string; columns: readonly string[] }[],
): Promise<void> {
  for (const { table, columns } of tables) {
    const schema = await query("SELECT name FROM pragma_table_info(?)", [table]);
    if (schema.length === 0 && columns.length === 0) violation(table, 1, "表が必要");
    const names = new Set(schema.map(({ name }) => name));
    for (const column of columns)
      if (!names.has(column)) violation(table, 1, `列 ${column} が必要`);
  }
}

export async function exportAccounts(
  work: string,
  force: boolean,
  timestamp: string | undefined,
  fetcher = fetch,
  env: Environment = process.env,
): Promise<void> {
  const startedAt =
    timestamp === undefined
      ? Date.now()
      : isoTime(timestamp, { file: "--exported-at", line: 1 }, "タイムゾーン付き ISO 8601");
  await publishStage(work, "export", force, async (directory) => {
    const query = legacyQuery(env, fetcher, "export");
    const fingerprint = databaseFingerprint(env.LEGACY_D1_DATABASE_ID!);
    await checkLegacyColumns(query, [
      ...legacyTables,
      { table: "deleted_accounts", columns: ["id", "completed_at_ms"] },
    ]);
    const [deletions] = await query(
      "SELECT COUNT(*) AS n FROM deleted_accounts WHERE completed_at_ms IS NULL",
    );
    if (deletions?.n !== 0) violation("deleted_accounts", 1, "退会の途中の行がないこと");

    const tables: Record<string, number> = {};
    for (const schema of legacyTables) {
      const { table, from, keys, columns, pageSize, filter } = schema;
      const order = keys.join(", ");
      const after = keys.length === 1 ? `${order} > ?` : `(${order}) > (?, ?)`;
      let cursor: (string | number)[] = [];
      let count = 0;
      for (;;) {
        const conditions = [filter, cursor.length ? after : undefined].filter(Boolean);
        const where = conditions.length ? ` WHERE ${conditions.join(" AND ")}` : "";
        const page = await query(
          `SELECT ${columns.join(", ")} FROM ${from}${where} ORDER BY ${order} LIMIT ${pageSize}`,
          cursor,
        );
        for (const [index, row] of page.entries()) {
          if (columns.some((field) => !Object.hasOwn(row, field)))
            violation(table, count + index + 1, "書き出す列が必要");
        }
        const last = page.at(-1);
        if (last) {
          const next = keys.map((key) => {
            const value = last[key];
            if (key === "chunk_index") {
              if (typeof value === "number" && Number.isSafeInteger(value)) return value;
            } else if (typeof value === "string") {
              return value;
            }
            violation(table, count + page.length, "ページを送る主キー");
          });
          if (next.every((value, index) => value === cursor[index]))
            violation(table, count + page.length, "ページを送る主キー");
          cursor = next;
        }
        writeLegacyRows(directory, schema, page, count > 0);
        count += page.length;
        if (page.length < pageSize) break;
      }
      tables[table] = count;
    }

    writeLegacyManifest(directory, startedAt, false, tables, fingerprint);
  });
}
