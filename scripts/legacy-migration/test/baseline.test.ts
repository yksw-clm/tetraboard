import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import { checkStageOrder, readBaseline, saveBaseline, tableCounts } from "../src/baseline.ts";
import { cleanup } from "../src/cleanup.ts";
import { convertAccounts } from "../src/convert/accounts.ts";
import { connectCf, connectSqlite } from "../src/d1.ts";
import { load } from "../src/load.ts";
import { migrationStages } from "../src/stages.ts";
import { verifyAccounts } from "../src/verify/accounts.ts";
import { synth } from "../src/synth.ts";
import { database, workspace } from "./work.ts";

test("段と D1 の名前と ID を付けた控えを保存し、同名でも別の D1 なら使わない", () => {
  const work = workspace();
  const name = "synthetic db";
  const remote = (id: string) =>
    connectCf({ local: false, name, database: id }, () => JSON.stringify({ name }));
  const { remoteName, remoteId } = remote("id-a");
  const d1 = { ...connectSqlite(database()), remoteName: remoteName!, remoteId: remoteId! };
  const rebuilt = remote("id-b");
  const counts = tableCounts(d1);
  saveBaseline(work, d1, counts);
  expect(
    JSON.parse(
      readFileSync(join(work, "reports/baseline-accounts-synthetic%20db-id-a.json"), "utf8"),
    ),
  ).toEqual({
    format: 2,
    stage: "accounts",
    counts,
  });
  expect(readBaseline(work, d1)).toEqual(counts);
  expect(readBaseline(work, rebuilt)).toBeUndefined();
});

test.each([
  ["baseline-local.json", {}, "古い形の控え"],
  ["baseline-accounts-local.json", {}, "古い形の控え"],
  ["baseline-accounts-local-local.json", {}, "format は 2"],
  ["baseline-accounts-local-local.json", { format: 99, stage: "accounts" }, "format は 2"],
  ["baseline-accounts-local-local.json", { format: 2, stage: "matches" }, "stage は accounts"],
])("古い控えや形の違う控えがあれば止まる (%s, %o)", (file, row, message) => {
  const work = workspace();
  const d1 = connectSqlite(database());
  saveBaseline(work, d1, tableCounts(d1));
  writeFileSync(join(work, "reports", file), JSON.stringify(row));
  expect(() => readBaseline(work, d1)).toThrow(message);
  expect(() => saveBaseline(work, d1, tableCounts(d1))).toThrow(message);
});

test("後ろの段の控えが残っていれば投入・検算・後片付けを断る", async () => {
  const work = workspace();
  await synth(work, false, 42, 10);
  await convertAccounts(work, join(work, "bots.txt"), false);
  const d1 = connectSqlite(database());
  saveBaseline(work, d1, tableCounts(d1));
  writeFileSync(join(work, "reports/baseline-matches-local-local.json"), "{}");
  const execute = vi.spyOn(d1, "execute");
  const query = vi.spyOn(d1, "query");
  await expect(load(work, false, () => d1)).rejects.toThrow("後ろの段を先に後片付けする");
  expect(() => verifyAccounts(work, false, d1)).toThrow("後ろの段を先に後片付けする");
  expect(() => cleanup(work, false, () => d1)).toThrow("後ろの段を先に後片付けする");
  expect(query).not.toHaveBeenCalled();
  expect(execute).not.toHaveBeenCalled();
});

test("段はアカウント、画像、対局の順で、後ろの段の控えだけを見る", () => {
  const work = workspace();
  const d1 = connectSqlite(database());
  mkdirSync(join(work, "reports"), { recursive: true });
  expect(migrationStages).toEqual(["accounts", "avatars", "matches"]);
  writeFileSync(join(work, "reports/baseline-matches-local-local.json"), "{}");
  expect(() => checkStageOrder(work, d1, "avatars")).toThrow("後ろの段を先に後片付けする");
  expect(() => checkStageOrder(work, d1, "matches")).not.toThrow();
  rmSync(join(work, "reports/baseline-matches-local-local.json"), {});
  writeFileSync(join(work, "reports/baseline-avatars-local-local.json"), "{}");
  expect(() => checkStageOrder(work, d1, "accounts")).toThrow("後ろの段を先に後片付けする");
  expect(() => checkStageOrder(work, d1, "avatars")).not.toThrow();
  expect(() => checkStageOrder(work, d1, "matches")).not.toThrow();
});
