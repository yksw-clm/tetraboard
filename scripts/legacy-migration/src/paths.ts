import {
  lstatSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmdirSync,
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

export function workPath(path: string): string {
  const work = realPathThroughExistingParents(resolve(path));
  const fromRepository = relative(repository, work);
  if (
    fromRepository === "" ||
    (!isAbsolute(fromRepository) &&
      fromRepository !== ".." &&
      !fromRepository.startsWith(`..${sep}`))
  ) {
    violation("--work", 1, "リポジトリの外を指定する");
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
  write: (temporary: string) => void | Promise<void>,
): Promise<void> {
  const target = stagePath(work, stage);
  if (lstatSync(target, { throwIfNoEntry: false })) {
    if (force) {
      rmSync(target, { recursive: true });
    } else {
      if (readdirSync(target).length) violation(stage, 1, "--force が必要");
      rmdirSync(target);
    }
  }
  mkdirSync(work, { recursive: true, mode: 0o700 });
  const temporary = mkdtempSync(join(work, `.${stage}-`));
  try {
    await write(temporary);
    renameSync(temporary, target);
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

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
