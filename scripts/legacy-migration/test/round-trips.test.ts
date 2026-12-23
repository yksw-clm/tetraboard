import { rebuildTallyStatements } from "@tetraboard/match-tallies";
import { join } from "node:path";
import { test, expect, vi } from "vitest";
import { synth } from "../src/synth.ts";
import { convertAccounts } from "../src/convert/accounts.ts";
import { convertMatches } from "../src/convert/matches.ts";
import { cfArgumentLimit, connectCf, connectSqlite } from "../src/d1.ts";
import { load } from "../src/load.ts";
import { verify } from "../src/verify/index.ts";
import { cleanup } from "../src/cleanup.ts";
import { readRows, writeRows } from "../src/jsonl.ts";
import { fakeCf, fakeTarget } from "./fake-cf.ts";
import { database, workspace } from "./work.ts";

async function fixture(large: boolean) {
  const work = workspace();
  await synth(work, false, 42, 200);
  const bots = join(work, "bots.txt");
  await convertAccounts(work, bots, false);
  await convertMatches(work, bots, false);
  if (large) {
    const dir = join(work, "convert-matches");
    const events = readRows(dir, "match_events.jsonl").map(({ row }) => row);
    for (const row of events.slice(0, 3)) row.events = JSON.stringify(["棋譜'😀".repeat(20_000)]);
    writeRows(dir, "match_events.jsonl", events);
  }
  const db = database();
  await load(work, false, () => connectSqlite(db));
  return { work, db };
}

test("プロフィールの追加列を投入・検算し、変わった行は後片付けで残す", async () => {
  const work = workspace();
  await synth(work, false, 42, 3);
  await convertAccounts(work, join(work, "bots.txt"), false);
  const db = database();
  const d1 = connectSqlite(db);
  const connect = () => d1;
  expect(await load(work, false, connect)).toBe("ok");
  expect(verify(work, false, d1, "accounts")).toBe(true);
  const profile = db.prepare(
    "SELECT message, favorite_games FROM profiles WHERE message IS NOT NULL",
  );
  expect(profile.get()).toEqual({
    message: "対局募集中",
    favorite_games: '["four-shogi","reversi"]',
  });
  db.exec("UPDATE profiles SET message = '変更後' WHERE message IS NOT NULL");
  db.exec("UPDATE profiles SET favorite_games = NULL WHERE favorite_games = '[\"shogi\"]'");
  expect(verify(work, true, d1, "accounts")).toBe(false);
  expect(cleanup(work, false, connect)).toBe(false);
  expect(profile.get()).toEqual({ message: "変更後", favorite_games: '["four-shogi","reversi"]' });
  expect(
    db.prepare("SELECT COUNT(*) AS n FROM profiles WHERE favorite_games IS NULL").get(),
  ).toEqual({ n: 1 });
});

test.each([false, true])("作り物の対局をまとめたあとの cf の往復数 (%s)", async (large) => {
  const { work, db } = await fixture(large);
  const argumentLimit = cfArgumentLimit("darwin", {});
  const { call, requests } = fakeCf(db, argumentLimit);
  const d1 = connectCf({ local: true }, call, { argumentLimit });
  const report = (kind: "load" | "verify" | "cleanup") => {
    const roundTrips = {
      // 長い棋譜は 2 束、集計は投入と後片付けの末尾にそれぞれ 1 束。
      load: [large ? 3 : 2, 2],
      verify: [0, 2],
      cleanup: [2, 1],
    };
    expect(
      ["write", "read"].map((type) => requests.filter((request) => request.kind === type).length),
    ).toEqual(roundTrips[kind]);
    for (const { statements } of requests)
      for (const { params } of statements) expect(params?.length ?? 0).toBeLessThanOrEqual(100);
    requests.length = 0;
  };
  expect(await load(work, false, () => d1, true, "matches")).toBe("ok");
  report("load");
  expect(verify(work, false, d1, "matches")).toBe(true);
  report("verify");
  expect(cleanup(work, false, () => d1, "matches")).toBe(true);
  report("cleanup");
});

test.each([false, true])(
  "書き込んだ直後に応答を失っても投入・検算・後片付けが通る (%s)",
  async (batch) => {
    const { work, db } = await fixture(true);
    const { call, lost, requests } = fakeCf(db);
    const onRetry = vi.fn<() => void>();
    const wait = vi.fn<(ms: number) => void>();
    const cf = connectCf(fakeTarget, call, { argumentLimit: 120_000, wait, onRetry });
    const { batch: writeBatch, ...single } = cf;
    const d1 = batch ? { ...single, batch: writeBatch } : single;
    lost.add((statements) => statements.some((sql) => sql.startsWith("INSERT INTO match_events ")));
    lost.add((statements) => statements.some((sql) => sql.startsWith("UPDATE match_events ")));
    lost.add((statements) => statements.some((sql) => sql.startsWith("INSERT INTO matches ")));
    lost.add((statements) => statements.some((sql) => sql.startsWith("WITH own_seats")));
    expect(await load(work, false, () => d1, true, "matches")).toBe("ok");
    expect(lost.size).toBe(0);
    expect(onRetry).toHaveBeenCalledTimes(4);
    expect(verify(work, false, d1, "matches")).toBe(true);
    const tallyWrites = requests.filter(({ statements }) =>
      statements.some(({ sql }) => sql.startsWith("WITH own_seats")),
    );
    expect(tallyWrites).toHaveLength(2);
    for (const { flag, statements } of tallyWrites) {
      expect(flag).toBe("--body");
      expect(statements).toHaveLength(1);
      expect(statements[0]!.sql).toContain("UPDATE matches SET tallied = 1");
    }
    expect(
      requests.some(
        ({ kind, statements }) =>
          kind === "write" &&
          statements.length > 1 &&
          statements.some(({ sql }) => sql.startsWith("INSERT INTO match_events")),
      ),
    ).toBe(batch);
    const tallies = db
      .prepare("SELECT * FROM match_tallies ORDER BY account_id, game_id, period")
      .all();
    expect(tallies.length).toBeGreaterThan(0);
    cf.atomic(rebuildTallyStatements());
    expect(
      db.prepare("SELECT * FROM match_tallies ORDER BY account_id, game_id, period").all(),
    ).toEqual(tallies);

    lost.add((statements) => statements.some((sql) => sql.startsWith("DELETE FROM ")));
    expect(cleanup(work, false, () => d1, "matches")).toBe(true);
    expect(lost.size).toBe(0);
    expect(onRetry).toHaveBeenCalledTimes(5);
    expect(wait.mock.calls).toEqual([[1000], [batch ? 3000 : 1000], [1000], [1000], [1000]]);
  },
);

test.each(["lost", "error"] as const)(
  "棋譜の続きまで効いた束が途中で止まっても流し直せる (%s)",
  async (failure) => {
    const { work, db } = await fixture(true);
    const argumentLimit = cfArgumentLimit("darwin", {});
    const { call, requests, partial } = fakeCf(db, argumentLimit);
    const onRetry = vi.fn<() => void>();
    const d1 = connectCf({ local: true }, call, { argumentLimit, wait: () => {}, onRetry });
    partial.set((sql) => {
      const firstUpdate = sql.findIndex((entry) => entry.startsWith("UPDATE match_events "));
      if (firstUpdate >= 0 && sql[firstUpdate + 1]?.startsWith("UPDATE match_events "))
        return firstUpdate + 1;
    }, failure);
    const result = await load(work, false, () => d1, true, "matches").catch(
      (error: unknown) => error,
    );
    const status =
      result instanceof Error && /\.sql:1: D1:1:/u.test(result.message) ? "error" : result;
    expect(status).toBe(failure === "error" ? "error" : "ok");
    expect(verify(work, false, d1, "matches")).toBe(failure === "lost");
    const recovered =
      failure === "error" ? await load(work, true, () => d1, false, "matches") : result;
    expect(recovered).toBe("ok");
    expect(onRetry).toHaveBeenCalledTimes(failure === "lost" ? 1 : 0);
    expect(partial.size).toBe(0);
    const eventWrites = new Set(
      requests
        .filter(({ kind }) => kind === "write")
        .flatMap(({ statements }) => statements.map(({ sql }) => sql))
        .filter((sql) => /^(INSERT INTO|UPDATE) match_events /u.test(sql)),
    );
    const eventInserts = [...eventWrites].filter((sql) => sql.startsWith("INSERT "));
    expect(eventInserts.some((sql) => sql.includes("), ("))).toBe(true);
    expect(verify(work, true, d1, "matches")).toBe(true);
    for (const sql of eventInserts) db.exec(sql);
    expect(verify(work, true, d1, "matches")).toBe(true);
    db.exec("UPDATE match_events SET events = '壊れた棋譜'");
    for (const sql of eventWrites) db.exec(sql);
    expect(verify(work, true, d1, "matches")).toBe(true);
    expect(cleanup(work, false, () => d1, "matches")).toBe(true);
  },
);

test("アカウントと対局の投入・後片付けの全 SQL は繰り返しても結果が同じ", async () => {
  const { work } = await fixture(true);
  const db = database();
  const argumentLimit = cfArgumentLimit("darwin", {});
  const { call, requests } = fakeCf(db, argumentLimit);
  const d1 = connectCf({ local: true }, call, { argumentLimit });
  const snapshot = () =>
    db
      .prepare("SELECT name FROM sqlite_schema WHERE type = 'table' ORDER BY name")
      .all()
      .map(({ name }) => db.prepare('SELECT * FROM "' + String(name) + '"').all());
  const repeatWrites = () => {
    const writes = requests.filter(({ kind }) => kind === "write");
    expect(writes.length).toBeGreaterThan(0);
    const first = snapshot();
    for (const { statements } of writes) for (const { sql } of statements) db.exec(sql);
    expect(snapshot()).toEqual(first);
    requests.length = 0;
  };

  const empty = snapshot();
  for (const stage of ["accounts", "matches"] as const) {
    // fixture のアカウントの控えは空の D1 への投入でも使える。
    expect(await load(work, stage === "accounts", () => d1, false, stage)).toBe("ok");
    repeatWrites();
    expect(verify(work, false, d1, stage)).toBe(true);
  }
  for (const stage of ["matches", "accounts"] as const) {
    expect(cleanup(work, false, () => d1, stage)).toBe(true);
    repeatWrites();
  }
  expect(snapshot()).toEqual(empty);
});
