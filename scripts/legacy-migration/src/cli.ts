import process from "node:process";
import { checkIdentities } from "./check-identities.ts";
import { cleanup } from "./cleanup.ts";
import { convertAccounts } from "./convert/accounts.ts";
import { convertMatches } from "./convert/matches.ts";
import { connectCf } from "./d1.ts";
import type { Destination } from "./d1.ts";
import { MigrationError, violation } from "./errors.ts";
import { exportAccounts } from "./export.ts";
import { load } from "./load.ts";
import { workPath } from "./paths.ts";
import { precheck } from "./precheck.ts";
import { synth } from "./synth.ts";
import { verifyAccounts } from "./verify/accounts.ts";

const targets = ["--local", "--remote", "--database", "--database-name"];
const options = {
  precheck: [],
  export: ["--exported-at"],
  synth: ["--seed", "--accounts"],
  convert: ["--bots"],
  "convert-matches": ["--bots", "--tournament-choices"],
  load: [...targets, "--apply", "--yes", "--require-empty"],
  cleanup: [...targets, "--apply", "--yes"],
  verify: targets,
  "check-identities": targets,
};
const switches = new Set(["--force", "--local", "--remote", "--apply", "--yes", "--require-empty"]);

function parse(argv: string[]) {
  const [name, ...args] = argv;
  if (name === undefined || !Object.hasOwn(options, name))
    violation("CLI", 1, "コマンドを指定する");
  const command = name as keyof typeof options;
  const allowed = new Set(["--work", "--force", ...options[command]]);
  const flags = new Map<string, string>();
  for (let index = 0; index < args.length; index++) {
    const flag = args[index];
    if (flag === undefined || !allowed.has(flag) || flags.has(flag))
      violation("CLI", 1, "オプションの組み合わせ");
    const value = switches.has(flag) ? "true" : args[++index];
    if (!value || (!switches.has(flag) && value.startsWith("--")))
      violation(flag, 1, "値を指定する");
    flags.set(flag, value);
  }
  return { command, flags };
}

function required(flags: Map<string, string>, flag: string): string {
  const value = flags.get(flag);
  if (!value) violation(flag, 1, "値を指定する");
  return value;
}

function natural(flags: Map<string, string>, flag: string): number {
  const value = required(flags, flag);
  if (!/^\d+$/u.test(value) || !Number.isSafeInteger(Number(value)))
    violation(flag, 1, "非負の安全な整数");
  return Number(value);
}

function destination(flags: Map<string, string>, apply: boolean): Destination {
  if (
    flags.has("--local") &&
    !targets.slice(1).some((flag) => flags.has(flag)) &&
    !flags.has("--yes")
  )
    return { local: true };
  if (!flags.has("--local") && flags.has("--remote")) {
    const database = required(flags, "--database");
    if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu.test(database))
      violation("--database", 1, "D1 の ID を指定する");
    const name = required(flags, "--database-name");
    if (apply && !flags.has("--yes")) violation("--remote", 1, "書き込みには --yes が必要");
    return { local: false, database, name };
  }
  violation("D1", 1, "--local または --database・--database-name・--remote を指定する");
}

async function run(): Promise<number> {
  const { command, flags } = parse(process.argv.slice(2));
  const work = workPath(required(flags, "--work"));
  const force = flags.has("--force");
  switch (command) {
    case "precheck":
      return precheck(work);
    case "export":
      await exportAccounts(work, force, flags.get("--exported-at"));
      break;
    case "synth":
      await synth(work, force, natural(flags, "--seed"), natural(flags, "--accounts"));
      break;
    case "convert":
      await convertAccounts(work, required(flags, "--bots"), force);
      break;
    case "convert-matches":
      await convertMatches(
        work,
        required(flags, "--bots"),
        force,
        flags.get("--tournament-choices"),
      );
      break;
    case "load":
    case "cleanup": {
      const apply = flags.has("--apply");
      if (!apply && [...targets, "--yes", "--require-empty"].some((flag) => flags.has(flag))) {
        violation(command, 1, "接続先を指定する場合は --apply が必要");
      }
      const target = apply ? destination(flags, true) : undefined;
      const connect = target && (() => connectCf(target));
      if (command === "load") {
        const result = await load(work, force, connect, flags.has("--require-empty"));
        if (result !== "ok") {
          console.log(
            result === "collision"
              ? "事前の確かめ: 投入先に別の値の行がある（reports/preflight.json を見る）"
              : "事前の確かめ: 投入先が空でない（reports/preflight.json を見る）",
          );
          return 1;
        }
      } else if (!cleanup(work, force, connect)) {
        console.log("後片付け: 控えと行数が違う（reports/cleanup.json を見る）");
        return 1;
      }
      break;
    }
    case "verify": {
      const success = verifyAccounts(work, force, connectCf(destination(flags, false)));
      console.log(success ? "検算: 成功" : "検算: 失敗（reports/verify.json を見る）");
      return success ? 0 : 1;
    }
    case "check-identities":
      for (const line of checkIdentities(work, force, connectCf(destination(flags, false))))
        console.log(line);
      break;
  }
  return 0;
}

try {
  process.exitCode = await run();
} catch (error) {
  console.error(error instanceof MigrationError ? error.message : "CLI:1: 処理に失敗");
  process.exitCode = 1;
}
