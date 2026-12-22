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

test.each([false, true])("作り物の対局をまとめたあとの cf の往復数 (%s)", async (large) => {
  const { work, db } = await fixture(large);
  const argumentLimit = cfArgumentLimit("darwin", {});
  const { call, requests } = fakeCf(db, argumentLimit);
  const d1 = connectCf({ local: true }, call, { argumentLimit });
  const report = (kind: "load" | "verify" | "cleanup") => {
    const roundTrips = {
      // 600 KB の上限では、長い棋譜を分けた文が 2 束になる。
      load: [large ? 2 : 1, 2],
      verify: [0, 2],
      cleanup: [1, 1],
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
    expect(await load(work, false, () => d1, true, "matches")).toBe("ok");
    expect(lost.size).toBe(0);
    expect(onRetry).toHaveBeenCalledTimes(3);
    expect(verify(work, false, d1, "matches")).toBe(true);
    expect(requests.some(({ kind, statements }) => kind === "write" && statements.length > 1)).toBe(
      batch,
    );

    lost.add((statements) => statements.some((sql) => sql.startsWith("DELETE FROM ")));
    expect(cleanup(work, false, () => d1, "matches")).toBe(true);
    expect(lost.size).toBe(0);
    expect(onRetry).toHaveBeenCalledTimes(4);
    expect(wait.mock.calls).toEqual([[1000], [batch ? 3000 : 1000], [1000], [1000]]);
  },
);
