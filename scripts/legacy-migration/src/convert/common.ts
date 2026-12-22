import { spawnSync } from "node:child_process";
import { basename, dirname } from "node:path";
import { readText } from "../jsonl.ts";
import { repository } from "../paths.ts";

export function toolVersion() {
  const options = { cwd: repository, encoding: "utf8" } as const;
  const head = spawnSync("git", ["rev-parse", "HEAD"], options);
  const status = spawnSync("git", ["status", "--porcelain"], options);
  return {
    commit:
      head.status === 0 && /^[0-9a-f]{40,64}$/u.test(head.stdout.trim())
        ? head.stdout.trim()
        : null,
    dirty: status.status === 0 && status.stdout.length > 0,
  };
}

export function readBots(path: string): Set<string> {
  return new Set(
    readText(dirname(path), basename(path))
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith("#")),
  );
}
