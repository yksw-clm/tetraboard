import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const cache = join(homedir(), ".cache", "tetraboard-load-check");
export const controlPath = join(cache, "control.json");
export const pidPath = join(cache, "pid.json");
export const statusPath = join(cache, "status.json");

export function writeJson(path: string, value: unknown) {
  const temp = `${path}.${process.pid}.tmp`;
  writeFileSync(temp, JSON.stringify(value, null, 2) + "\n", { mode: 0o600 });
  renameSync(temp, path);
}

export function readJson(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return undefined;
  }
}

export function processIdentity(pid: number) {
  try {
    return (
      execFileSync("ps", ["-p", String(pid), "-o", "lstart=", "-o", "command="], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }).trim() || null
    );
  } catch {
    return null;
  }
}

export function lock() {
  mkdirSync(cache, { recursive: true, mode: 0o700 });
  const owner = { pid: process.pid, identity: processIdentity(process.pid) };
  if (!owner.identity) throw new Error("実行中のプロセスを確認できません。");
  try {
    writeFileSync(pidPath, JSON.stringify(owner), { flag: "wx", mode: 0o600 });
  } catch {
    throw new Error("PID ファイルがあります。stop.ts で停止状態を確認してください。");
  }
}
