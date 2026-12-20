import { lstatSync, rmSync } from "node:fs";
import { join } from "node:path";
import { accountTables } from "./account-tables.ts";
import type { AccountTable } from "./account-tables.ts";
import type { D1 } from "./d1.ts";
import { integer, json, readObject } from "./jsonl.ts";
import { publishFile, stagePath } from "./paths.ts";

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
function filename(d1: D1): string {
  return `baseline-${encodeURIComponent(d1.remoteName ?? "local")}.json`;
}
export function readBaseline(work: string, d1: D1): Counts | undefined {
  const directory = stagePath(work, "reports");
  const file = filename(d1);
  if (!lstatSync(join(directory, file), { throwIfNoEntry: false })) return undefined;
  return counts(readObject(directory, file), file);
}
export function saveBaseline(work: string, d1: D1, before: Counts): void {
  if (!readBaseline(work, d1)) publishFile(work, "reports", filename(d1), json(before), false);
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
