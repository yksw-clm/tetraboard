import process from "node:process";
import { MigrationError, violation } from "./errors.ts";
import { object } from "./jsonl.ts";
import type { Row } from "./jsonl.ts";
import { legacyTables, writeLegacy } from "./legacy.ts";
import type { LegacyData } from "./legacy.ts";
import { publishStage } from "./paths.ts";
import { isoTime } from "./time.ts";

export function assertSelect(sql: string): void {
  if (!/^SELECT\s/iu.test(sql) || sql.includes(";"))
    violation("SQL", 1, "固定の SELECT だけを使う");
}

type Environment = Record<string, string | undefined>;

function legacyQuery(env: Environment, fetcher: typeof fetch) {
  const {
    LEGACY_CF_ACCOUNT_ID: account,
    LEGACY_D1_DATABASE_ID: database,
    LEGACY_D1_TOKEN: token,
  } = env;
  if (!account || !database || !token) violation("export", 1, "環境変数をそろえる");
  const url = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(account)}/d1/database/${encodeURIComponent(database)}/query`;
  return async (sql: string, params: string[] = []): Promise<Row[]> => {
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
      violation("export", 1, "Cloudflare に接続できること");
    }

    if (!response.ok || (object(payload) && payload.success === false)) {
      const errors = object(payload) && Array.isArray(payload.errors) ? payload.errors : [];
      const codes = errors
        .map((error: unknown) => (object(error) ? error.code : undefined))
        .filter((code): code is number => typeof code === "number" && Number.isSafeInteger(code));
      if (!codes.length) violation("export", 1, "Cloudflare の応答が失敗");
      throw new MigrationError(
        `Cloudflare: ${codes.join(", ")}${codes.includes(10000) ? "（トークンの権限が足りない）" : ""}`,
      );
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
      violation("export", 1, "Cloudflare の応答の形");
    }
    return result.results;
  };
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
    const query = legacyQuery(env, fetcher);
    for (const { table, columns } of [
      ...legacyTables,
      { table: "deleted_accounts", columns: ["id", "completed_at_ms"] },
    ]) {
      const schema = await query("SELECT name FROM pragma_table_info(?)", [table]);
      const names = new Set(schema.map(({ name }) => name));
      for (const column of columns)
        if (!names.has(column)) violation(table, 1, `列 ${column} が必要`);
    }
    const [deletions] = await query(
      "SELECT COUNT(*) AS n FROM deleted_accounts WHERE completed_at_ms IS NULL",
    );
    if (deletions?.n !== 0) violation("deleted_accounts", 1, "退会の途中の行がないこと");

    const data: LegacyData = {
      user: [],
      account: [],
      guest_sessions: [],
      guest_account_merges: [],
    };
    for (const { table, from, key, columns } of legacyTables) {
      let cursor: string | undefined;
      for (;;) {
        const where = cursor === undefined ? "" : ` WHERE ${key} > ?`;
        const page = await query(
          `SELECT ${columns.join(", ")} FROM ${from}${where} ORDER BY ${key} LIMIT 500`,
          cursor === undefined ? [] : [cursor],
        );
        for (const row of page) {
          const line = data[table].length + 1;
          if (columns.some((field) => !Object.hasOwn(row, field)))
            violation(table, line, "書き出す列が必要");
          data[table].push(row);
        }
        if (page.length < 500) break;
        const next = page.at(-1)?.[key];
        if (typeof next !== "string" || next === cursor)
          violation(table, data[table].length, "ページを送る主キー");
        cursor = next;
      }
    }

    writeLegacy(directory, startedAt, data, false);
  });
}
