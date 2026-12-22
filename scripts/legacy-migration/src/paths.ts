import {
  lstatSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { isAbsolute, join, dirname, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { violation } from "./errors.ts";

export const repository = realpathSync(fileURLToPath(new URL("../../../", import.meta.url)));

function realPathThroughExistingParents(path: string): string {
  if (lstatSync(path, { throwIfNoEntry: false })) return realpathSync(path);
  return join(realPathThroughExistingParents(dirname(path)), relative(dirname(path), path));
}

export function workPath(path: string, option = "--work"): string {
  const work = realPathThroughExistingParents(resolve(path));
  const fromRepository = relative(repository, work);
  if (
    fromRepository === "" ||
    (!isAbsolute(fromRepository) &&
      fromRepository !== ".." &&
      !fromRepository.startsWith(`..${sep}`))
  ) {
    violation(option, 1, "リポジトリの外を指定する");
  }
  return work;
}

export function stagePath(work: string, stage: string): string {
  const path = join(work, stage);
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (stat && !stat.isDirectory()) violation(stage, 1, "通常のディレクトリを使う");
  return path;
}

export async function publishStage(
  work: string,
  stage: string,
  force: boolean,
  write: (temporary: string) => void | StageReports | Promise<void | StageReports>,
): Promise<void> {
  const target = stagePath(work, stage);
  const checkStage = () => {
    if (!force && lstatSync(target, { throwIfNoEntry: false }) && readdirSync(target).length)
      violation(stage, 1, "--force が必要");
  };
  checkStage();
  mkdirSync(work, { recursive: true, mode: 0o700 });
  const temporary = mkdtempSync(join(work, `.${stage}-`));
  let restoreFailed = false;
  try {
    const pending = join(temporary, stage);
    mkdirSync(pending, { mode: 0o700 });
    const reports = await write(pending);
    const outputs: { from: string | null; to: string }[] = [{ from: pending, to: target }];
    for (const [i, { file, content, replace }] of (reports ?? []).entries()) {
      const directory = checkOutputFile(work, "reports", file, replace ?? force);
      mkdirSync(directory, { recursive: true, mode: 0o700 });
      const to = join(directory, file);
      if (lstatSync(to, { throwIfNoEntry: false })?.isDirectory())
        violation(file, 1, "ファイルに書けること");
      const from = content === null ? null : join(temporary, `report-${i}`);
      if (from !== null && content !== null) writeFileSync(from, content, { mode: 0o600 });
      outputs.push({ from, to });
    }
    checkStage();
    const restore: (() => void)[] = [];
    try {
      for (const [i, { from, to }] of outputs.entries()) {
        if (lstatSync(to, { throwIfNoEntry: false })) {
          const backup = join(temporary, `previous-${i}`);
          renameSync(to, backup);
          restore.push(() => renameSync(backup, to));
        }
        if (from !== null) {
          renameSync(from, to);
          restore.push(() => renameSync(to, from));
        }
      }
    } catch (error) {
      for (const undo of restore.toReversed()) {
        try {
          undo();
        } catch {
          restoreFailed = true;
        }
      }
      if (restoreFailed) violation(stage, 1, "前の出力の控えを作業ディレクトリから戻す");
      throw error;
    }
  } finally {
    if (!restoreFailed) rmSync(temporary, { recursive: true, force: true });
  }
}

type StageReports = { file: string; content: string | null; replace?: boolean }[];

export function checkOutputFile(work: string, stage: string, file: string, force: boolean): string {
  const directory = stagePath(work, stage);
  if (lstatSync(join(directory, file), { throwIfNoEntry: false }) && !force) {
    violation(file, 1, "--force が必要");
  }
  return directory;
}

export function publishFile(
  work: string,
  stage: string,
  file: string,
  content: string,
  force: boolean,
): void {
  const directory = checkOutputFile(work, stage, file, force);
  const target = join(directory, file);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const temporary = mkdtempSync(join(directory, ".write-"));
  try {
    const path = join(temporary, file);
    writeFileSync(path, content, { mode: 0o600 });
    if (force) renameSync(path, target);
    else linkSync(path, target);
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}
