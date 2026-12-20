import { join } from "node:path";
import { readdirSync } from "node:fs";
import { expect, test, vi } from "vitest";
import { assertSelect, exportAccounts } from "../src/export.ts";
import { legacyTables } from "../src/legacy.ts";
import { snapshot, workspace } from "./work.ts";

const env = {
  LEGACY_CF_ACCOUNT_ID: "synthetic-account",
  LEGACY_D1_DATABASE_ID: "synthetic-database",
  LEGACY_D1_TOKEN: "synthetic-token",
};

function success(results: unknown[]) {
  return Response.json({ success: true, result: [{ success: true, results }] });
}

function fakeD1(size: number, options: { missing?: boolean; pending?: boolean } = {}) {
  const pages: { sql: string; params: string[] }[] = [];
  const rows = Array.from({ length: size }, (_, i) => ({
    id: String(i).padStart(4, "0"),
    createdAt: i % 2 ? 1_700_000_000_000 : "1700000000000",
  }));
  const fetcher = vi.fn<typeof fetch>(async (_input: unknown, request?: RequestInit) => {
    expect(request?.method).toBe("POST");
    expect(request?.signal).toBeInstanceOf(AbortSignal);
    expect(request?.headers).toMatchObject({ Authorization: "Bearer synthetic-token" });
    const { sql, params } = JSON.parse(String(request?.body)) as { sql: string; params: string[] };
    assertSelect(sql);
    if (sql.includes("pragma_table_info")) {
      const table = params[0];
      const columns =
        table === "deleted_accounts"
          ? ["id", "completed_at_ms"]
          : (legacyTables.find((shape) => shape.table === table)?.columns ?? []);
      return success(
        (options.missing && table === "account" ? columns.slice(1) : columns).map((name) => ({
          name,
        })),
      );
    }
    if (sql.includes("COUNT(*)")) return success([{ n: options.pending ? 1 : 0 }]);
    if (sql.includes('FROM "user"')) {
      pages.push({ sql, params });
      return success(rows.filter(({ id }) => !params[0] || id > params[0]).slice(0, 500));
    }
    if (sql.includes("FROM account ")) {
      return success([
        {
          id: "synthetic-page-key",
          userId: "0000",
          providerId: "google",
          accountId: "synthetic-subject",
          createdAt: 1_700_000_000_000,
          extra: "synthetic-unused",
        },
      ]);
    }
    return success([]);
  });
  return { fetcher, pages };
}

test.each([500, 501])("主キーでページを送る (%i 行)", async (size) => {
  const work = workspace();
  const { fetcher, pages } = fakeD1(size);
  await exportAccounts(work, false, "2026-12-20T00:00:00Z", fetcher, env);
  const files = snapshot(join(work, "export"));
  expect(pages).toEqual([
    { sql: `SELECT id, createdAt FROM "user" ORDER BY id LIMIT 500`, params: [] },
    {
      sql: `SELECT id, createdAt FROM "user" WHERE id > ? ORDER BY id LIMIT 500`,
      params: ["0499"],
    },
  ]);
  expect(files["user.jsonl"]?.split("\n")).toHaveLength(size + 1);
  expect(files["user.jsonl"]).toContain('"createdAt":"1700000000000"');
  expect(files["user.jsonl"]).toContain('"createdAt":1700000000000');
  expect(files["account.jsonl"]).toBe(
    '{"userId":"0000","providerId":"google","accountId":"synthetic-subject","createdAt":1700000000000}\n',
  );
  expect(JSON.parse(files["manifest.json"] ?? "")).toMatchObject({
    format: 1,
    synthetic: false,
    exportedAt: Date.UTC(2026, 11, 20),
    tables: { user: size },
  });
});

test.each([
  [{ missing: true }, "account:1: 列 id が必要"],
  [{ pending: true }, "deleted_accounts:1: 退会の途中の行がないこと"],
] as const)("書き出しの前の確認で止まる (%o)", async (options, message) => {
  const work = workspace();
  const { fetcher, pages } = fakeD1(0, options);
  await expect(exportAccounts(work, false, undefined, fetcher, env)).rejects.toThrow(message);
  expect(pages).toEqual([]);
  expect(readdirSync(work)).toEqual([]);
});

test.each([403, 200])("HTTP と応答本体の失敗で Cloudflare のコードを出す (%i)", async (status) => {
  const work = workspace();
  const fetcher = async () =>
    Response.json(
      { success: false, errors: [{ code: 10000, message: "synthetic-private" }] },
      { status },
    );
  await expect(exportAccounts(work, false, undefined, fetcher, env)).rejects.toThrow(
    /^Cloudflare: 10000（トークンの権限が足りない）$/u,
  );
  expect(readdirSync(work)).toEqual([]);
});

test("SELECT の固定文だけを通す", () => {
  expect(() => assertSelect("SELECT id FROM accounts")).not.toThrow();
  for (const sql of ["DELETE FROM accounts", "SELECTED id", "SELECT 1; SELECT 2"]) {
    expect(() => assertSelect(sql)).toThrow("固定の SELECT");
  }
});
