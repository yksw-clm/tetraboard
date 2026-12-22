import { mkdirSync, unlinkSync } from "node:fs";
import { cache, controlPath, pidPath, processIdentity, readJson, writeJson } from "./files.ts";

async function stop() {
  mkdirSync(cache, { recursive: true, mode: 0o700 });
  const owner = readJson(pidPath) as { pid?: number; identity?: string } | undefined;
  if (!owner) {
    console.log("実行中の負荷確認はありません。");
    return;
  }
  const { pid, identity } = owner;
  if (
    typeof pid !== "number" ||
    !Number.isSafeInteger(pid) ||
    pid <= 1 ||
    typeof identity !== "string" ||
    !identity.includes("load-check/")
  ) {
    throw new Error("PID ファイルの形式が不正です。");
  }
  const sameProcess = () => processIdentity(pid) === identity;
  const sameOwner = () => JSON.stringify(readJson(pidPath)) === JSON.stringify(owner);
  const signalProcess = (signal: NodeJS.Signals) => {
    try {
      process.kill(pid, signal);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
    }
  };
  writeJson(controlPath, { command: "stop" });
  if (sameProcess()) {
    signalProcess("SIGTERM");
    const deadline = performance.now() + 75_000;
    while (sameOwner() && sameProcess() && performance.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    if (sameOwner() && sameProcess()) {
      signalProcess("SIGKILL");
      const killedBy = performance.now() + 5000;
      while (sameProcess() && performance.now() < killedBy) {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      if (sameProcess()) throw new Error("SIGKILL 後もプロセスがあります。");
    }
  }
  if (sameOwner()) unlinkSync(pidPath);
  console.log("負荷確認を停止しました。");
}

await stop().catch(() => {
  console.error("停止を確認できませんでした。");
  process.exitCode = 1;
});
