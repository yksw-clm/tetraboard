import { lstatSync, rmSync } from "node:fs";
import { join } from "node:path";
import { accountTables } from "./account-tables.ts";
import type { D1 } from "./d1.ts";
import { violation } from "./errors.ts";
import { integer, json, object, readObject } from "./jsonl.ts";
import { publishFile, stagePath } from "./paths.ts";
import { accountsStage, migrationStages } from "./stages.ts";

const defaultTables = accountTables.map(({ table }) => table);
type Counts = Record<string, number>;

function counts(row: Record<string, unknown>, file: string, tables: readonly string[]): Counts {
  return Object.fromEntries(
    tables.map((table) => [table, integer(row[table], { file, line: 1 }, table)]),
  );
}
export function tableCounts(d1: D1, tables: readonly string[] = defaultTables): Counts {
  const columns = tables.map((table) => `(SELECT COUNT(*) FROM ${table}) AS ${table}`);
  return counts(
    d1.query<Record<string, unknown>>(`SELECT ${columns.join(", ")}`, [])[0] ?? {},
    "D1",
    tables,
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

export function checkStageOrder(work: string, d1: D1, current: string = accountsStage): void {
  const directory = stagePath(work, "reports");
  for (const stage of migrationStages.slice(
    migrationStages.findIndex((name) => name === current) + 1,
  )) {
    checkOldBaseline(directory, d1, stage);
    const file = filename(d1, stage);
    if (exists(directory, file)) violation(file, 1, "後ろの段を先に後片付けする");
  }
}
export function readBaseline(
  work: string,
  d1: D1,
): Record<(typeof defaultTables)[number], number> | undefined;
export function readBaseline(
  work: string,
  d1: D1,
  stage: string,
  tables: readonly string[],
): Counts | undefined;
export function readBaseline(
  work: string,
  d1: D1,
  stage: string = accountsStage,
  tables: readonly string[] = defaultTables,
): Counts | undefined {
  const directory = stagePath(work, "reports");
  const file = filename(d1, stage);
  checkOldBaseline(directory, d1, stage);
  if (!exists(directory, file)) return undefined;
  const row = readObject(directory, file);
  if (row.format !== 2) violation(file, 1, "format は 2");
  if (row.stage !== stage) violation(file, 1, `stage は ${stage}`);
  if (!object(row.counts)) violation(file, 1, "counts は表ごとの件数");
  return counts(row.counts, file, tables);
}
export function saveBaseline(
  work: string,
  d1: D1,
  before: Counts,
  stage: string = accountsStage,
  tables: readonly string[] = defaultTables,
): void {
  if (!readBaseline(work, d1, stage, tables))
    publishFile(
      work,
      "reports",
      filename(d1, stage),
      json({ format: 2, stage, counts: before }),
      false,
    );
}
export function finishCleanup(
  work: string,
  d1: D1,
  before: Counts,
  stage: string = accountsStage,
  tables: readonly string[] = defaultTables,
): boolean {
  const after = tableCounts(d1, tables);
  const difference = Object.fromEntries(
    tables.map((table) => [table, after[table]! - before[table]!]),
  );
  publishFile(
    work,
    "reports",
    stage === accountsStage ? "cleanup.json" : `cleanup-${stage}.json`,
    json(difference),
    true,
  );
  if (Object.values(difference).some((count) => count !== 0)) return false;
  rmSync(join(stagePath(work, "reports"), filename(d1, stage)), {});
  return true;
}
