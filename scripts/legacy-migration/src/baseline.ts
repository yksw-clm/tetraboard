import { lstatSync, rmSync } from "node:fs";
import { join } from "node:path";
import { accountTables } from "./account-tables.ts";
import type { AccountTable } from "./account-tables.ts";
import type { D1 } from "./d1.ts";
import { violation } from "./errors.ts";
import { integer, json, object, readObject } from "./jsonl.ts";
import { publishFile, stagePath } from "./paths.ts";
import { accountsStage, migrationStages } from "./stages.ts";

type Counts = Record<AccountTable["table"], number>;

function counts(row: Record<string, unknown>, file: string): Counts {
  return Object.fromEntries(
    accountTables.map(({ table }) => [table, integer(row[table], { file, line: 1 }, table)]),
  ) as Counts;
}
export function tableCounts(d1: D1): Counts {
  const columns = accountTables.map(({ table }) => `(SELECT COUNT(*) FROM ${table}) AS ${table}`);
  return counts(
    d1.query<Record<string, unknown>>(`SELECT ${columns.join(", ")}`, [])[0] ?? {},
    "D1",
  );
}
function filename(d1: D1, stage: string = accountsStage): string {
  return `baseline-${stage}-${encodeURIComponent(d1.remoteName ?? "local")}-${encodeURIComponent(d1.remoteId ?? "local")}.json`;
}

function exists(directory: string, file: string): boolean {
  return !!lstatSync(join(directory, file), { throwIfNoEntry: false });
}

function checkOldBaseline(directory: string, d1: D1, stage: string): void {
  const name = encodeURIComponent(d1.remoteName ?? "local");
  for (const file of [`baseline-${name}.json`, `baseline-${stage}-${name}.json`]) {
    if (exists(directory, file)) violation(file, 1, "古い形の控え");
  }
}

export function checkStageOrder(work: string, d1: D1): void {
  const directory = stagePath(work, "reports");
  for (const stage of migrationStages.slice(migrationStages.indexOf(accountsStage) + 1)) {
    checkOldBaseline(directory, d1, stage);
    const file = filename(d1, stage);
    if (exists(directory, file)) violation(file, 1, "後ろの段を先に後片付けする");
  }
}
export function readBaseline(work: string, d1: D1): Counts | undefined {
  const directory = stagePath(work, "reports");
  const file = filename(d1);
  checkOldBaseline(directory, d1, accountsStage);
  if (!exists(directory, file)) return undefined;
  const row = readObject(directory, file);
  if (row.format !== 2) violation(file, 1, "format は 2");
  if (row.stage !== accountsStage) violation(file, 1, `stage は ${accountsStage}`);
  if (!object(row.counts)) violation(file, 1, "counts は表ごとの件数");
  return counts(row.counts, file);
}
export function saveBaseline(work: string, d1: D1, before: Counts): void {
  if (!readBaseline(work, d1))
    publishFile(
      work,
      "reports",
      filename(d1),
      json({ format: 2, stage: accountsStage, counts: before }),
      false,
    );
}
export function finishCleanup(work: string, d1: D1, before: Counts): boolean {
  const after = tableCounts(d1);
  const difference = Object.fromEntries(
    accountTables.map(({ table }) => [table, after[table] - before[table]]),
  );
  publishFile(work, "reports", "cleanup.json", json(difference), true);
  if (Object.values(difference).some((count) => count !== 0)) return false;
  rmSync(join(stagePath(work, "reports"), filename(d1)), {});
  return true;
}
