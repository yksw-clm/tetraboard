import { readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import { readBaseline } from "../src/baseline.ts";
import { accountTables, primaryKey, tableColumns } from "../src/account-tables.ts";
import { checkIdentities } from "../src/check-identities.ts";
import { cleanup } from "../src/cleanup.ts";
import { convertAccounts } from "../src/convert/accounts.ts";
import { connectCf, connectSqlite } from "../src/d1.ts";
import { databaseFingerprint } from "../src/guards.ts";
import { manifest as readManifest, readRows, writeRows } from "../src/jsonl.ts";
import { load } from "../src/load.ts";
import { repository, workPath } from "../src/paths.ts";
import { synth } from "../src/synth.ts";
import { verifyAccounts } from "../src/verify/accounts.ts";
import { database, snapshot, workspace } from "./work.ts";

async function fixture() {
  const work = workspace();
  await synth(work, false, 42, 200);
  const bots = join(work, "bots.txt");
  await convertAccounts(work, bots, false);
  return { work, bots };
}

test("synth から検算まで通る。再変換で同じ出力を作り、途中から流し直せる", async () => {
  const { work, bots } = await fixture();
  const exported = snapshot(join(work, "export"));
  const botList = readFileSync(bots, "utf8");
  const converted = snapshot(join(work, "convert"));
  await synth(work, true, 42, 200);
  expect(snapshot(join(work, "export"))).toEqual(exported);
  expect(readFileSync(bots, "utf8")).toBe(botList);
  await expect(convertAccounts(work, bots, false)).rejects.toThrow("--force");
  await convertAccounts(work, bots, true);
  expect(snapshot(join(work, "convert"))).toEqual(converted);
  await load(work, false);
  const statements = snapshot(join(work, "load"));
  await expect(load(work, false)).rejects.toThrow("--force");
  const db = database();
  const d1 = connectSqlite(db);
  const interrupted = vi
    .fn<typeof d1.execute>(d1.execute)
    .mockImplementationOnce(d1.execute)
    .mockImplementation(() => {
      throw new Error("synthetic interruption");
    });
  await expect(
    load(work, true, () => ({ local: true as const, query: d1.query, execute: interrupted })),
  ).rejects.toThrow("SQL の実行に失敗");
  expect(readBaseline(work, d1)?.accounts).toBe(0);
  expect(verifyAccounts(work, false, d1)).toBe(false);
  await load(work, true, () => d1);
  expect(snapshot(join(work, "load"))).toEqual(statements);
  expect(verifyAccounts(work, true, d1)).toBe(true);
  const before = db.prepare("SELECT id FROM accounts").all();
  await load(work, true, () => d1);
  expect(db.prepare("SELECT id FROM accounts").all()).toEqual(before);
  expect(verifyAccounts(work, true, d1)).toBe(true);
  expect(checkIdentities(work, false, d1)).toEqual(["google: あり", "discord: あり", "x: あり"]);
});

test("同じ主キーの別のログイン手段を上書きせず、検算で見つける", async () => {
  const { work } = await fixture();
  const db = database();
  const d1 = connectSqlite(db);
  await load(work, false, () => d1);
  db.exec(
    "INSERT INTO accounts VALUES ('synthetic-other', 1); UPDATE account_identities SET account_id = 'synthetic-other' WHERE (provider, subject) = (SELECT provider, subject FROM account_identities LIMIT 1);",
  );
  const execute = vi.spyOn(d1, "execute");
  expect(await load(work, true, () => d1)).toBe("collision");
  expect(execute).not.toHaveBeenCalled();
  expect(verifyAccounts(work, false, d1)).toBe(false);
  expect(
    db.prepare("SELECT subject FROM account_identities WHERE account_id = 'synthetic-other'").all(),
  ).toHaveLength(1);
  cleanup(work, false, () => d1);
  expect(
    db.prepare("SELECT subject FROM account_identities WHERE account_id = 'synthetic-other'").all(),
  ).toHaveLength(1);
});

test("後片付けは投入した行を消し、既存のログインと追加されたセッションを残す", async () => {
  const { work } = await fixture();
  const db = database();
  const d1 = connectSqlite(db);
  db.exec(
    "INSERT INTO accounts VALUES ('synthetic-owner', 1); INSERT INTO account_identities VALUES ('google', 'synthetic-owner', 'synthetic-owner', 1);",
  );
  await load(work, false, () => d1);
  expect(readBaseline(work, d1)?.legacy_profile_ids).toBe(0);
  expect(db.prepare("SELECT COUNT(*) AS n FROM legacy_profile_ids").get()).toEqual({ n: 140 });
  expect(verifyAccounts(work, false, d1)).toBe(true);
  expect(cleanup(work, false, () => d1)).toBe(true);
  expect(db.prepare("SELECT * FROM legacy_profile_ids").all()).toEqual([]);
  expect(db.prepare("SELECT * FROM profiles").all()).toEqual([]);
  expect(db.prepare("SELECT * FROM handle_history").all()).toEqual([]);
  expect(readBaseline(work, d1)).toBeUndefined();
  expect(verifyAccounts(work, true, d1)).toBe(false);
  const report = JSON.parse(readFileSync(join(work, "reports/verify.json"), "utf8")) as Record<
    string,
    { matched: number; different: number }
  >;
  for (const count of Object.values(report)) {
    expect(count.matched).toBe(0);
    expect(count.different).toBeGreaterThan(0);
  }
  expect(db.prepare("SELECT id FROM accounts").all()).toEqual([{ id: "synthetic-owner" }]);
  expect(db.prepare("SELECT subject FROM account_identities").all()).toEqual([
    { subject: "synthetic-owner" },
  ]);

  await load(work, true, () => d1);
  db.exec(
    "INSERT INTO sessions (token_hash, account_id, created_at, expires_at, max_age_ms, id, device) SELECT 'synthetic-extra-session', id, 1, 2, 3, lower(hex(randomblob(16))), NULL FROM accounts WHERE id != 'synthetic-owner' ORDER BY id LIMIT 1;",
  );
  expect(cleanup(work, false, () => d1)).toBe(false);
  expect(readBaseline(work, d1)?.accounts).toBe(1);
  expect(JSON.parse(readFileSync(join(work, "reports/cleanup.json"), "utf8"))).toEqual({
    accounts: 1,
    account_identities: 0,
    account_merges: 0,
    sessions: 1,
    legacy_profile_ids: 0,
    profiles: 0,
    handle_history: 0,
  });
  expect(db.prepare("SELECT token_hash FROM sessions").all()).toEqual([
    { token_hash: "synthetic-extra-session" },
  ]);
  expect(db.prepare("SELECT id FROM accounts").all()).toHaveLength(2);
});

test("プロフィールのトリガーは @ID の履歴を増やさず、検算で履歴の時刻を比べる", async () => {
  const { work } = await fixture();
  const directory = join(work, "convert");
  const db = database();
  const d1 = connectSqlite(db);
  expect(await load(work, false, () => d1)).toBe("ok");
  const history = readRows(directory, "handle_history.jsonl").map(({ row }) => row);
  expect(history.length).toBeGreaterThan(0);
  expect(db.prepare("SELECT * FROM handle_history ORDER BY handle").all()).toEqual(history);
  expect(verifyAccounts(work, false, d1)).toBe(true);
  db.exec(
    "UPDATE handle_history SET claimed_at = (SELECT updated_at FROM profiles WHERE profiles.handle = handle_history.handle)",
  );
  expect(verifyAccounts(work, true, d1)).toBe(false);
  expect(JSON.parse(readFileSync(join(work, "reports", "verify.json"), "utf8"))).toMatchObject({
    handle_claimed_at: { matched: 0, different: history.length },
  });
  const { exportedAt } = readManifest(directory);
  db.prepare("UPDATE handle_history SET claimed_at = ?").run(exportedAt);
  writeRows(
    directory,
    "handle_history.jsonl",
    history.map((row) => ({ ...row, claimed_at: exportedAt })),
  );
  expect(verifyAccounts(work, true, d1)).toBe(false);
  expect(JSON.parse(readFileSync(join(work, "reports", "verify.json"), "utf8"))).toMatchObject({
    handle_history: { matched: history.length, different: 0 },
    handle_claimed_at: { matched: 0, different: history.length },
  });
});

test("ほかの人の @ID が履歴にあれば SQL の投入前に止まる", async () => {
  const { work } = await fixture();
  const db = database();
  const d1 = connectSqlite(db);
  const handle = String(readRows(join(work, "convert"), "handle_history.jsonl")[0]?.row.handle);
  db.prepare("INSERT INTO handle_history VALUES (?, 'synthetic-other', 1)").run(handle);
  const execute = vi.spyOn(d1, "execute");
  expect(await load(work, false, () => d1)).toBe("collision");
  expect(execute).not.toHaveBeenCalled();
  expect(JSON.parse(readFileSync(join(work, "reports", "preflight.json"), "utf8"))).toMatchObject({
    handle_history: { handle: 1 },
  });
});

test("後片付けで、名前が変わったプロフィールとその @ID の履歴を残す", async () => {
  const { work } = await fixture();
  const db = database();
  const d1 = connectSqlite(db);
  expect(await load(work, false, () => d1)).toBe("ok");
  db.exec(
    "UPDATE profiles SET display_name = '変えた名前' WHERE handle = (SELECT MIN(handle) FROM profiles)",
  );
  expect(cleanup(work, false, () => d1)).toBe(false);
  const remaining = db
    .prepare(
      "SELECT display_name FROM profiles JOIN accounts ON accounts.id = profiles.account_id JOIN handle_history USING (handle)",
    )
    .all();
  expect(remaining).toEqual([{ display_name: "変えた名前" }]);
  expect(db.prepare("SELECT COUNT(*) AS n FROM profiles").get()).toEqual({ n: 1 });
  expect(db.prepare("SELECT COUNT(*) AS n FROM handle_history").get()).toEqual({ n: 1 });
});

test("公開プロフィール ID の衝突と参照先の欠落を見つけ、違う値の行を残す", async () => {
  const { work } = await fixture();
  const db = database();
  const d1 = connectSqlite(db);
  db.exec("INSERT INTO legacy_profile_ids VALUES ('synthetic-existing', 'synthetic-other')");
  expect(await load(work, false, () => d1, true)).toBe("not-empty");
  db.exec("DELETE FROM legacy_profile_ids");
  expect(await load(work, true, () => d1, true)).toBe("ok");
  const profile = db.prepare(
    "SELECT public_profile_id, account_id FROM legacy_profile_ids JOIN account_merges ON account_id = source_account_id LIMIT 1",
  );
  const row = profile.get() as { public_profile_id: string; account_id: string };
  db.prepare("DELETE FROM account_merges WHERE source_account_id = ?").run(row.account_id);
  expect(verifyAccounts(work, false, d1)).toBe(false);
  expect(JSON.parse(readFileSync(join(work, "reports/verify.json"), "utf8"))).toMatchObject({
    legacy_profile_ids: { different: 0 },
    profile_id_account_exists: { different: 1 },
  });

  db.prepare("UPDATE legacy_profile_ids SET account_id = ? WHERE public_profile_id = ?").run(
    "synthetic-other",
    row.public_profile_id,
  );
  const execute = vi.spyOn(d1, "execute");
  expect(await load(work, true, () => d1)).toBe("collision");
  expect(execute).not.toHaveBeenCalled();
  expect(JSON.parse(readFileSync(join(work, "reports/preflight.json"), "utf8"))).toMatchObject({
    legacy_profile_ids: { public_profile_id: 1 },
  });
  expect(cleanup(work, false, () => d1)).toBe(false);
  expect(db.prepare("SELECT * FROM legacy_profile_ids").all()).toEqual([
    { public_profile_id: row.public_profile_id, account_id: "synthetic-other" },
  ]);
});

test("SQL のバイト上限を守り、引用符を含む値を往復させる", async () => {
  const { work } = await fixture();
  const file = join(work, "convert", "accounts.jsonl");
  const id = "合成'入力;".repeat(2000);
  writeFileSync(
    file,
    [0, 1, 2, 3, 4].map((i) => JSON.stringify({ id: id + i, created_at: 1 }) + "\n").join(""),
  );
  await load(work, false);
  const accountSql = Object.entries(snapshot(join(work, "load"))).filter(([name]) =>
    name.endsWith("-accounts.sql"),
  );
  expect(accountSql.length).toBeGreaterThan(1);
  const db = database();
  for (const [, sql] of accountSql) {
    expect(new TextEncoder().encode(sql).length).toBeLessThanOrEqual(90_000);
    db.exec(sql);
  }
  expect(db.prepare("SELECT id FROM accounts WHERE id = ?").all(id + "0")).toEqual([
    { id: id + "0" },
  ]);
  writeFileSync(file, JSON.stringify({ id: "synthetic-private\nrow", created_at: 1 }) + "\n");
  await expect(load(work, true)).rejects.toThrow(
    /^accounts\.jsonl:1: SQL の文字列に NUL や改行がないこと$/u,
  );
});

function logicalOperators(sql: string): string[] {
  return sql.replaceAll(/'(?:[^']|'')*'/gu, "''").match(/\b(?:AND|OR)\b/giu) ?? [];
}

function tupleCount(sql: string): number {
  return sql.split("), (").length;
}

test("最大のバッチでも投入、後片付け、検算の SQL が深い式を作らない", async () => {
  const work = workspace();
  await synth(work, false, 42, 1100);
  await convertAccounts(work, join(work, "bots.txt"), false);
  const d1 = connectSqlite(database());
  const batch = vi.spyOn(d1, "batch");
  const query = vi.spyOn(d1, "query");

  await load(work, false, () => d1);
  const inserts = batch.mock.calls.flatMap(([sql]) => sql);
  query.mockClear();
  expect(verifyAccounts(work, false, d1)).toBe(true);
  const selects = query.mock.calls;
  batch.mockClear();
  cleanup(work, false, () => d1);
  const deletes = batch.mock.calls.flatMap(([sql]) => sql);

  // node:sqlite は sqlite3_limit を公開しないので、最大の束を作って SQL の形を確かめる。
  const selectOperators: Record<string, string[]> = {
    legacy_profile_ids: ["OR"],
    sessions: ["AND", "AND"],
  };
  for (const schema of accountTables) {
    const { table } = schema;
    const columns = tableColumns(schema).join(", ");
    const tableInserts = inserts.filter((sql) => sql.startsWith(`INSERT INTO ${table} `));
    const tableDeletes = deletes.filter((sql) => sql.startsWith(`DELETE FROM ${table} `));
    expect(Math.max(...tableInserts.map(tupleCount))).toBe(100);
    expect(Math.max(...tableDeletes.map(tupleCount))).toBe(100);
    for (const sql of tableInserts) {
      expect(sql).toContain(`INSERT INTO ${table} (${columns}) VALUES (`);
      expect(logicalOperators(sql)).toEqual([]);
    }
    for (const sql of tableDeletes) {
      expect(sql).toContain(
        table === "profiles" || table === "sessions"
          ? `DELETE FROM ${table} WHERE EXISTS (SELECT 1 FROM (VALUES (`
          : `DELETE FROM ${table} WHERE (${columns}) IN (VALUES (`,
      );
      expect(logicalOperators(sql)).toHaveLength(
        table === "accounts" ? 8 : table === "handle_history" || table === "profiles" ? 1 : 0,
      );
      expect(new TextEncoder().encode(sql + "\n").length).toBeLessThanOrEqual(90_000);
    }
    const tableSelects = selects.filter(([sql]) => sql.includes(`JOIN ${table} t ON `));
    expect(Math.max(...tableSelects.map(([, params]) => params.length))).toBe(100);
    for (const [sql, params] of tableSelects) {
      const key = primaryKey(schema);
      expect(sql).toContain(
        key.map((col, i) => `t.${col} = expected.column${i + 1}`).join(" AND "),
      );
      expect(sql.match(/\?/gu)).toHaveLength(params.length);
      expect(new TextEncoder().encode(sql).length).toBeLessThanOrEqual(90_000);
      expect(logicalOperators(sql)).toEqual([
        ...(selectOperators[table] ?? []),
        ...key.slice(1).map(() => "AND"),
      ]);
    }
  }
});

test("リポジトリの下を、存在しないパスやシンボリックリンクから指定しても止める", () => {
  const work = workspace();
  const alias = join(work, "linked");
  symlinkSync(repository, alias);
  expect(() => workPath(join(repository, "new-dir"))).toThrow("--work");
  expect(() => workPath(join(alias, "new-dir"))).toThrow("--work");
});

test("リモート D1 を名前で照合する。cf のエラーや行の内容は出さない", () => {
  const call = vi.fn<(args: string[]) => string>((args: string[]) => {
    if (args[1] === "get") return JSON.stringify({ name: "synthetic-db" });
    return JSON.stringify([{ success: true, results: [{ id: "synthetic-value" }] }]);
  });
  const dest = { local: false, database: "synthetic-db-id", name: "synthetic-db" } as const;
  expect(() => connectCf({ ...dest, name: "Synthetic-db" }, call)).toThrow("--database-name");
  expect(call).toHaveBeenCalledTimes(1);
  const d1 = connectCf(dest, call);
  expect(d1.query("SELECT id FROM accounts WHERE id = ?", ["synthetic-value"])).toEqual([
    { id: "synthetic-value" },
  ]);
  expect(call).toHaveBeenLastCalledWith([
    "d1",
    "query",
    "synthetic-db-id",
    "--body",
    JSON.stringify({ sql: "SELECT id FROM accounts WHERE id = ?", params: ["synthetic-value"] }),
    "--quiet",
  ]);
  expect(() => d1.query("DELETE FROM accounts", [])).toThrow("SELECT");
});

test("最初の控えを使い続け、変換をやり直して残った行を検算で見つける", async () => {
  const { work, bots } = await fixture();
  const db = database();
  const d1 = connectSqlite(db);
  expect(await load(work, false, () => d1, true)).toBe("ok");
  const baseline = readBaseline(work, d1);
  expect(await load(work, true, () => d1, true)).toBe("not-empty");
  const [guest] = d1.query<{ account_id: string }>(
    "SELECT account_id FROM sessions JOIN legacy_profile_ids USING (account_id) LIMIT 1",
    [],
  );
  writeFileSync(bots, readFileSync(bots, "utf8") + guest!.account_id + "\n");
  await convertAccounts(work, bots, true);
  expect(await load(work, true, () => d1)).toBe("ok");
  expect(readBaseline(work, d1)).toEqual(baseline);
  expect(verifyAccounts(work, false, d1)).toBe(false);
  const report: unknown = JSON.parse(readFileSync(join(work, "reports/verify.json"), "utf8"));
  expect(report).toMatchObject({
    accounts: { different: 0 },
    accounts_count: { different: 1 },
    sessions_count: { different: 1 },
    legacy_profile_ids_count: { different: 1 },
  });
});

test("account_id と provider の一意制約も投入前に照合する", async () => {
  const { work } = await fixture();
  const db = database();
  const d1 = connectSqlite(db);
  await load(work, false, () => d1);
  db.exec(
    "UPDATE account_identities SET subject = 'synthetic-alternate' WHERE (provider, subject) = (SELECT provider, subject FROM account_identities LIMIT 1)",
  );
  const execute = vi.spyOn(d1, "execute");
  expect(await load(work, true, () => d1)).toBe("collision");
  expect(execute).not.toHaveBeenCalled();
  const report: unknown = JSON.parse(readFileSync(join(work, "reports/preflight.json"), "utf8"));
  expect(report).toMatchObject({
    account_identities: { "provider,subject": 0, "account_id,provider": 1 },
  });
});

test.each([
  [true, "tetraboard-staging-apac", true],
  [true, "tetraboard-staging", false],
  [true, "fictional-db", false],
  [false, "tetraboard-staging-apac", false],
  [false, "tetraboard-staging", false],
  [false, "fictional-db", false],
  [false, "tetraboard-prod", true],
])("cf が返した D1 名と作り物の印を照合する", async (synthetic, name, allowed) => {
  const { work } = await fixture();
  const manifestPath = join(work, "convert/manifest.json");
  const manifest: unknown = JSON.parse(readFileSync(manifestPath, "utf8"));
  writeFileSync(
    manifestPath,
    JSON.stringify({
      ...(manifest as object),
      synthetic,
      ...(!synthetic && { sourceD1Fingerprint: databaseFingerprint("fictional-source-id") }),
    }),
  );
  const local = connectSqlite(database());
  const call = vi.fn<(args: string[]) => string>(() => JSON.stringify({ name }));
  const remote = connectCf({ local: false, database: "fictional-db-id", name }, call);
  const simulated = { ...local, remoteName: remote.remoteName!, remoteId: remote.remoteId! };
  const result = await load(work, false, () => simulated).catch((error: unknown) => error);
  expect(result instanceof Error ? result.message : result).toBe(
    allowed
      ? "ok"
      : `D1:1: リモートへの書き込み先は ${synthetic ? "tetraboard-staging-apac" : "tetraboard-prod"} に限る`,
  );
  expect(call).toHaveBeenCalledExactlyOnceWith(["d1", "get", "fictional-db-id", "--quiet"]);
  const clean = await Promise.resolve()
    .then(() => cleanup(work, false, () => simulated))
    .catch((error: unknown) => error);
  const expected = synthetic
    ? allowed
      ? true
      : "D1:1: リモートへの書き込み先は tetraboard-staging-apac に限る"
    : "manifest.json:1: 後片付けは作り物に限る";
  expect(clean instanceof Error ? clean.message : clean).toBe(expected);
});
