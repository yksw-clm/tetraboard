import { createHash } from "node:crypto";
import { join } from "node:path";
import { readdirSync } from "node:fs";
import { expect, test, vi } from "vitest";
import { assertSelect, exportAccounts } from "../src/export.ts";
import { legacyTables } from "../src/legacy.ts";
import { emptyDatabase, fakeLegacyD1, legacyEnv as env, snapshot, workspace } from "./work.ts";

function success(results: unknown[]) {
  return Response.json({ success: true, result: [{ success: true, results }] });
}

function fakeD1(size: number, options: { missing?: string; pending?: boolean } = {}) {
  const pages: { sql: string; params: string[] }[] = [];
  const rows = Array.from({ length: size }, (_, i) => ({
    name: "合成名",
    username: null,
    avatarPresetId: null,
    profileMessage: "対局募集中",
    favoriteGames: '["shogi"]',
    updatedAt: 1_700_000_000_000,
    isAnonymous: 1,
    guestNameCustomized: 1,
    avatarKey: "synthetic-image",
    id: String(i).padStart(4, "0"),
    createdAt: i % 2 ? 1_700_000_000_000 : "1700000000000",
    publicProfileId: i === 0 ? "abcdef00-0000-4000-8000-000000000001" : null,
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
        columns.filter((name) => `${table}.${name}` !== options.missing).map((name) => ({ name })),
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
    {
      sql: `SELECT id, createdAt, publicProfileId, name, username, avatarPresetId, profileMessage, favoriteGames, updatedAt, isAnonymous, guestNameCustomized FROM "user" ORDER BY id LIMIT 500`,
      params: [],
    },
    {
      sql: `SELECT id, createdAt, publicProfileId, name, username, avatarPresetId, profileMessage, favoriteGames, updatedAt, isAnonymous, guestNameCustomized FROM "user" WHERE id > ? ORDER BY id LIMIT 500`,
      params: ["0499"],
    },
  ]);
  expect(files["user.jsonl"]?.split("\n")).toHaveLength(size + 1);
  expect(files["user.jsonl"]).toContain('"createdAt":"1700000000000"');
  expect(files["user.jsonl"]).toContain('"createdAt":1700000000000');
  expect(files["user.jsonl"]).toContain('"publicProfileId":"abcdef00-0000-4000-8000-000000000001"');
  expect(files["user.jsonl"]).toContain('"publicProfileId":null');
  expect(files["user.jsonl"]).not.toContain("avatarKey");
  expect(files["account.jsonl"]).toBe(
    '{"userId":"0000","providerId":"google","accountId":"synthetic-subject","createdAt":1700000000000}\n',
  );
  expect(JSON.parse(files["manifest.json"] ?? "")).toMatchObject({
    format: 2,
    synthetic: false,
    exportedAt: Date.UTC(2026, 11, 20),
    tables: { user: size },
  });
});

test.each([
  [{ missing: "account.id" }, "account:1: 列 id が必要"],
  [{ missing: "user.publicProfileId" }, "user:1: 列 publicProfileId が必要"],
  [{ missing: "user.profileMessage" }, "user:1: 列 profileMessage が必要"],
  [{ missing: "user.favoriteGames" }, "user:1: 列 favoriteGames が必要"],
  [{ missing: "user.updatedAt" }, "user:1: 列 updatedAt が必要"],
  [{ missing: "match_event_chunks.events_json" }, "match_event_chunks:1: 列 events_json が必要"],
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

test("対局と大会を 2 回書き出すと、全表が同じ順と値になる", async () => {
  const db = emptyDatabase();
  for (const { from, columns } of legacyTables)
    db.exec(`CREATE TABLE ${from} (${columns.join(", ")})`);
  db.exec(`
    CREATE TABLE deleted_accounts (id, completed_at_ms);
    INSERT INTO matches VALUES ('match', 'four-shogi', 'rated', 1, 2, ' { "score": 2 } ');
    INSERT INTO tournaments VALUES
      ('past', 7, '確定', 'four-shogi', NULL, 1, 2),
      ('now', 8, '未確定', 'four-shogi', NULL, NULL, NULL);
    INSERT INTO tournament_entries VALUES ('a', 'past', 'player', 0), ('b', 'now', 'player', 0);
    INSERT INTO tournament_scores VALUES ('a', 'past', 12, 1, 1), ('b', 'now', 24, 2, NULL);
  `);
  const row = db.prepare("INSERT INTO match_event_chunks VALUES (?, ?, ?, 1, ?)");
  for (let index = 39; index >= 0; index--) row.run("match", index, index, " [1] ");
  row.run("next-match", 0, 0, " [] ");
  const { fetcher, queries } = fakeLegacyD1(db);
  const work = workspace();
  const replay = workspace();
  const timestamp = "2026-12-20T00:00:00Z";
  await exportAccounts(work, false, timestamp, fetcher, env);
  expect(queries.filter(({ sql }) => sql.includes("FROM match_event_chunks"))).toEqual([
    {
      sql: "SELECT match_id, chunk_index, start_index, event_count, events_json FROM match_event_chunks ORDER BY match_id, chunk_index LIMIT 5",
      params: [],
    },
    ...Array.from({ length: 8 }, (_, index) => index * 5 + 4).map((index) => ({
      sql: "SELECT match_id, chunk_index, start_index, event_count, events_json FROM match_event_chunks WHERE (match_id, chunk_index) > (?, ?) ORDER BY match_id, chunk_index LIMIT 5",
      params: ["match", index],
    })),
  ]);
  await exportAccounts(replay, false, timestamp, fetcher, env);
  const files = snapshot(join(work, "export"));
  expect(snapshot(join(replay, "export"))).toEqual(files);
  expect(
    files["match_event_chunks.jsonl"]
      ?.trimEnd()
      .split("\n")
      .map((line) => JSON.parse(line)),
  ).toEqual([
    ...Array.from({ length: 40 }, (_, index) => ({
      match_id: "match",
      chunk_index: index,
      start_index: index,
      event_count: 1,
      events_json: " [1] ",
    })),
    { match_id: "next-match", chunk_index: 0, start_index: 0, event_count: 1, events_json: " [] " },
  ]);
  expect(files["matches.jsonl"]).toBe(
    JSON.stringify({
      id: "match",
      game: "four-shogi",
      mode: "rated",
      started_at_ms: 1,
      ended_at_ms: 2,
      record_json: ' { "score": 2 } ',
    }) + "\n",
  );
  expect(files["tournaments.jsonl"]).toBe(
    '{"key":"past","public_id":7,"name":"確定","game":"four-shogi","starts_at_ms":null,"ends_at_ms":1,"finalized_at_ms":2}\n',
  );
  expect(files["tournament_entries.jsonl"]).toBe(
    '{"id":"a","tournament_key":"past","account_id":"player","deleted":0}\n',
  );
  expect(files["tournament_scores.jsonl"]).toBe(
    '{"entry_id":"a","tournament_key":"past","points_units":12,"games":1,"final_rank":1}\n',
  );
  expect(files["manifest.json"]).not.toContain(env.LEGACY_D1_DATABASE_ID);
  expect(JSON.parse(files["manifest.json"]!)).toEqual({
    format: 2,
    exportedAt: Date.UTC(2026, 11, 20),
    synthetic: false,
    sourceD1Fingerprint: createHash("sha256").update(env.LEGACY_D1_DATABASE_ID).digest("hex"),
    tables: {
      user: 0,
      account: 0,
      guest_sessions: 0,
      guest_account_merges: 0,
      matches: 1,
      match_event_chunks: 41,
      match_participant_accounts: 0,
      elo_rating_changes: 0,
      skill_rating_changes: 0,
      tournaments: 1,
      tournament_entries: 1,
      tournament_scores: 1,
    },
  });
});

test.each(["19", 19])("最後の鍵が型違いか繰り返しなら止める (%o)", async (chunk_index) => {
  const { fetcher } = fakeD1(0);
  const work = workspace();
  const repeat: typeof fetch = (input, request) => {
    const { sql } = JSON.parse(String(request?.body)) as { sql: string };
    if (!sql.includes("FROM match_event_chunks")) return fetcher(input, request);
    return Promise.resolve(
      success(
        Array.from({ length: 5 }, (_, index) => ({
          match_id: "match",
          chunk_index: index === 4 ? chunk_index : index,
          start_index: index,
          event_count: 1,
          events_json: "[]",
        })),
      ),
    );
  };
  await expect(exportAccounts(work, false, undefined, repeat, env)).rejects.toThrow(
    "ページを送る主キー",
  );
  expect(readdirSync(work)).toEqual([]);
});
