import { readFileSync } from "node:fs";
import process from "node:process";
import { DatabaseSync } from "node:sqlite";
import { connectCf, type Destination } from "../../legacy-migration/src/d1.ts";
import { MigrationError, violation } from "../../legacy-migration/src/errors.ts";
import { checkExport } from "./check.ts";
import { replayDeletions } from "./deletions.ts";
import { repairLobby } from "./lobby.ts";
import { restoreTallies } from "./tallies.ts";
import { restoreTournaments } from "./tournaments.ts";
import { restoreRows } from "./rows.ts";

function parse(argv: string[]) {
  const [command, ...args] = argv;
  if (
    command !== "deletions" &&
    command !== "lobby" &&
    command !== "rows" &&
    command !== "tournaments" &&
    command !== "tallies"
  )
    violation("CLI", 1, "deletions, lobby, tournaments, rows または tallies を指定する");
  const switches = new Set(["--local", "--remote", "--apply", "--yes"]);
  const options = new Set(["--export", "--database", "--database-name", "--exported-at"]);
  if (command === "rows") options.add("--skip-tables");
  if (command === "tallies") {
    options.delete("--export");
    options.delete("--exported-at");
  }
  const flags = new Map<string, string>();
  for (let index = 0; index < args.length; index++) {
    const flag = args[index];
    if (!flag || flags.has(flag) || (!options.has(flag) && !switches.has(flag)))
      violation("CLI", 1, "オプションの組み合わせを確かめる");
    const value = switches.has(flag) ? "true" : args[++index];
    if (!value || value.startsWith("--")) violation(flag, 1, "値を指定する");
    flags.set(flag, value);
  }

  const apply = flags.has("--apply");
  if (apply !== flags.has("--yes")) violation("CLI", 1, "--apply と --yes を一緒に指定する");
  const file = flags.get("--export");

  const database = flags.get("--database");
  const name = flags.get("--database-name");
  let destination: Destination;
  if (flags.has("--local") && !flags.has("--remote") && !database && !name) {
    destination = { local: true };
  } else if (
    flags.has("--remote") &&
    !flags.has("--local") &&
    name &&
    database &&
    /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu.test(database)
  ) {
    destination = { local: false, database, name };
  } else {
    violation("D1", 1, "--local または --database・--database-name・--remote を指定する");
  }

  if (command === "tallies") return { command, apply, destination } as const;
  if (!file) violation("--export", 1, "書き出しの SQL ファイルを指定する");
  const at = flags.get("--exported-at");
  const exportedAt = Number(at);
  if (!at || !/^\d+$/u.test(at) || !Number.isSafeInteger(exportedAt))
    violation("--exported-at", 1, "書き出しの時刻を Unix 時刻のミリ秒で指定する");
  return {
    command,
    apply,
    file,
    destination,
    exportedAt,
    skip: flags.get("--skip-tables")?.split(",") ?? [],
  } as const;
}

const show = (line: unknown) => console.log(JSON.stringify(line));

function run(): number {
  const args = parse(process.argv.slice(2));
  if (args.command === "tallies") {
    show(restoreTallies(connectCf(args.destination), args.apply));
    return 0;
  }
  const { command, apply, file, destination, exportedAt, skip } = args;
  // 書き出しは読むためだけに使う。外部キーの参照先があとに出てきても読み込む。
  const source = new DatabaseSync(":memory:", { enableForeignKeyConstraints: false });
  try {
    source.exec(readFileSync(file, "utf8"));
    const target = connectCf(destination);
    checkExport(source, target, exportedAt);
    if (command === "rows") return restoreRows(source, target, apply, skip, show);
    if (command === "tournaments") {
      restoreTournaments(source, target, apply, show);
      return 0;
    }
    if (command === "deletions") {
      const remaining = replayDeletions(source, target, apply, show);
      if (remaining === undefined) return 0;
      show({ remaining });
      return remaining === 0 ? 0 : 1;
    }
    repairLobby(target, apply, exportedAt, (plan) => {
      console.log(
        JSON.stringify(
          Object.fromEntries(
            Object.entries(plan).map(([action, ids]) => [action, { count: ids.length, ids }]),
          ),
        ),
      );
    });
    return 0;
  } finally {
    source.close();
  }
}

try {
  process.exitCode = run();
} catch (error) {
  console.error(error instanceof MigrationError ? error.message : "CLI:1: 処理に失敗");
  process.exitCode = 1;
}
