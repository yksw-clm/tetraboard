import { backfillTactics } from "./backfill-tactics.ts";
import process from "node:process";
import { connectBucket } from "./avatars/bucket.ts";
import { copyAvatars } from "./avatars/copy.ts";
import { convertAvatars, exportAvatars } from "./avatars/input.ts";
import { reconcileImages } from "./avatars/reconcile.ts";
import { synthAvatars } from "./avatars/synth.ts";
import { checkIdentities } from "./check-identities.ts";
import { convertAccounts } from "./convert/accounts.ts";
import { convertMatches } from "./convert/matches.ts";
import { connectCf as openCf } from "./d1.ts";
import type { Destination } from "./d1.ts";
import { MigrationError, violation } from "./errors.ts";
import { exportAccounts } from "./export.ts";
import { workPath } from "./paths.ts";
import { precheck } from "./precheck.ts";
import { synth } from "./synth.ts";
import { accountsStage, stages } from "./stages.ts";
import type { MigrationStage } from "./stages.ts";

const targets = ["--local", "--remote", "--database", "--database-name"];
const options = {
  precheck: [],
  export: ["--exported-at"],
  synth: ["--seed", "--accounts"],
  convert: ["--bots"],
  "convert-matches": ["--bots", "--tournament-choices"],
  "backfill-tactics": [...targets, "--apply", "--yes"],
  load: [...targets, "--stage", "--apply", "--yes"],
  cleanup: [...targets, "--stage", "--apply", "--yes"],
  verify: [...targets, "--stage"],
  "check-identities": targets,
  "export-avatars": [],
  "synth-avatars": ["--seed"],
  "convert-avatars": [],
  "copy-avatars": ["--bucket", "--local", "--remote", "--from-dir"],
  "load-avatars": [...targets, "--apply", "--yes"],
  "verify-avatars": [...targets, "--bucket"],
  "cleanup-avatars": [...targets, "--apply", "--yes", "--bucket"],
  "reconcile-images": [...targets, "--bucket", "--apply", "--yes"],
};
const switches = new Set(["--force", "--local", "--remote", "--apply", "--yes", "--require-empty"]);

function parse(argv: string[]) {
  const [name, ...args] = argv;
  if (name === undefined || !Object.hasOwn(options, name))
    violation("CLI", 1, "コマンドを指定する");
  const command = name as keyof typeof options;
  const stageOption =
    command === "load" || command === "verify" || command === "cleanup"
      ? (`${command}Options` as const)
      : undefined;
  const extra = stageOption
    ? Object.values(stages).flatMap((stage) => stage[stageOption] ?? [])
    : [];
  const allowed = new Set(["--work", "--force", ...options[command], ...extra]);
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
  const stageName = flags.get("--stage") ?? accountsStage;
  if (!Object.hasOwn(stages, stageName)) violation("--stage", 1, "移行の段を指定する");
  const stage = stages[stageName as MigrationStage];
  const stageOptions = stageOption && stage[stageOption];
  for (const flag of extra) {
    if (flags.has(flag) && !stageOptions?.includes(flag)) violation(flag, 1, "この段では使えない");
  }
  return { command, flags, stage };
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
  const { command, flags, stage } = parse(process.argv.slice(2));
  if (command === "backfill-tactics") {
    const apply = flags.has("--apply");
    const explicit = targets.some((flag) => flags.has(flag));
    if (apply && !explicit) violation(command, 1, "--apply には接続先が必要");
    if (!apply && flags.has("--yes")) violation(command, 1, "--yes には --apply が必要");
    const target = explicit ? destination(flags, apply) : { local: true as const };
    const { matches, seats, skipped } = backfillTactics(connectCf(target), apply);
    console.log(
      `${apply ? "書き込み" : "試算"}: 対象 ${matches} 局、${seats} 席、読み込めない棋譜 ${skipped} 局`,
    );
    return 0;
  }
  const work = workPath(required(flags, "--work"));
  const force = flags.has("--force");
  const context = {
    work,
    force,
    flags,
    printItems(items: string[]) {
      if (items.length) console.log(`変換の報告を確かめる（${items.join("、")}）`);
    },
  };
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
      return stage[command]({ ...context, target, connect });
    }
    case "verify": {
      const target = destination(flags, false);
      return stage.verify({ ...context, target, connect: () => connectCf(target) });
    }
    case "check-identities":
      for (const line of checkIdentities(work, force, connectCf(destination(flags, false))))
        console.log(line);
      break;
    case "export-avatars":
      await exportAvatars(work, force, process.env);
      break;
    case "synth-avatars":
      await synthAvatars(work, force, natural(flags, "--seed"));
      break;
    case "convert-avatars":
      await convertAvatars(work, force);
      break;
    case "copy-avatars": {
      const local = flags.has("--local");
      if (local === flags.has("--remote")) violation(command, 1, "--local または --remote が必要");
      const bucket = connectBucket({ local, name: required(flags, "--bucket") });
      await copyAvatars(work, bucket, process.env, flags.get("--from-dir"));
      break;
    }
    case "load-avatars":
    case "cleanup-avatars": {
      // 前からある名前。`load --stage avatars`・`cleanup --stage avatars` と同じ。
      const apply = flags.has("--apply");
      if (!apply && [...targets, "--yes", "--bucket"].some((flag) => flags.has(flag)))
        violation(command, 1, "接続先を指定する場合は --apply が必要");
      const target = apply ? destination(flags, true) : undefined;
      const connect = target && (() => connectCf(target));
      const avatarCommand =
        command === "load-avatars" ? stages.avatars.load : stages.avatars.cleanup;
      return avatarCommand({ ...context, target, connect });
    }
    case "verify-avatars":
      return stages.avatars.verify({
        ...context,
        target: destination(flags, false),
        connect: () => connectCf(destination(flags, false)),
      });
    case "reconcile-images": {
      const apply = flags.has("--apply");
      if (flags.has("--yes") && !apply) violation(command, 1, "--yes は --apply と一緒に使う");
      if (apply && !flags.has("--yes")) violation(command, 1, "書き込みには --yes が必要");
      if (apply && flags.has("--local")) flags.delete("--yes");
      const target = destination(flags, apply);
      const bucket = connectBucket({ local: target.local, name: required(flags, "--bucket") });
      reconcileImages(work, connectCf(target), bucket, apply);
      break;
    }
  }
  return 0;
}

let retries = 0;
let usedCf = false;
function connectCf(target: Destination) {
  usedCf = true;
  return openCf(target, undefined, { onRetry: () => retries++ });
}

try {
  process.exitCode = await run();
} catch (error) {
  console.error(error instanceof MigrationError ? error.message : "CLI:1: 処理に失敗");
  process.exitCode = 1;
} finally {
  if (usedCf) console.error(`cf のやり直し: ${retries} 回`);
}
