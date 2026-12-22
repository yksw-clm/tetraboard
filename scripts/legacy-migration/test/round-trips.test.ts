import { join } from "node:path";
import { test, expect, vi } from "vitest";
import { synth } from "../src/synth.ts";
import { convertAccounts } from "../src/convert/accounts.ts";
import { convertMatches } from "../src/convert/matches.ts";
import { connectSqlite } from "../src/d1.ts";
import { load } from "../src/load.ts";
import { verify } from "../src/verify/index.ts";
import { cleanup } from "../src/cleanup.ts";
import { readRows, writeRows } from "../src/jsonl.ts";
import { database, workspace } from "./work.ts";
test.each([false, true])("作り物の対局をまとめて投入・検算・後片付けする (%s)", async (large) => {
  const work = workspace();
  await synth(work, false, 42, 200);
  const bots = join(work, "bots.txt");
  await convertAccounts(work, bots, false);
  await convertMatches(work, bots, false);
  const dir = join(work, "convert-matches");
  const events = readRows(dir, "match_events.jsonl").map(({ row }) => row);
  if (large) {
    for (const row of events.slice(0, 3)) row.events = JSON.stringify(["棋譜'😀".repeat(20_000)]);
    writeRows(dir, "match_events.jsonl", events);
  }
  const d1 = connectSqlite(database());
  await load(work, false, () => d1);
  const spies = [vi.spyOn(d1, "execute"), vi.spyOn(d1, "batch"), vi.spyOn(d1, "query")];
  const report = (name: "load" | "verify" | "cleanup") => {
    const roundTrips = {
      load: large ? [0, 10, 11] : [0, 2, 11],
      verify: [0, 0, 9],
      cleanup: [0, 1, 1],
    };
    expect(spies.map((spy) => spy.mock.calls.length)).toEqual(roundTrips[name]);
    spies.forEach((spy) => spy.mockClear());
  };
  expect(await load(work, false, () => d1, true, "matches")).toBe("ok");
  report("load");
  expect(verify(work, false, d1, "matches")).toBe(true);
  report("verify");
  expect(cleanup(work, false, () => d1, "matches")).toBe(true);
  report("cleanup");
});
