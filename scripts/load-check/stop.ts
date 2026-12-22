import { mkdirSync, unlinkSync } from "node:fs";
import { cache, controlPath, pidPath, processIdentity, readJson, writeJson } from "./files.ts";

const args = process.argv.slice(2);
if (args.some((arg) => arg !== "--finish")) throw new Error("引数は --finish だけです。");
const finish = args.includes("--finish");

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
  if (finish) {
    // 片付けて終える: 投了・退室を待つ。シグナルは送らない。
    writeJson(controlPath, { command: "finish" });
    const deadline = performance.now() + 13 * 60_000;
    while (sameOwner() && sameProcess() && performance.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    if (sameOwner() && sameProcess())
      console.log("片付けが終わりません。stop.ts を引数なしで実行して止めます。");
    else {
      console.log("負荷確認を片付けて終えました。");
      return;
    }
  }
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
