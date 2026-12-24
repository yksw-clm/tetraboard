import { fork } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, truncateSync } from "node:fs";
import { availableParallelism } from "node:os";
import { fitSkillTiers } from "@tetraboard/rating/calibration";
import { fourReversi } from "../src/index.ts";
import { seats } from "../src/turn.ts";
import {
  benchCandidates,
  chooseBenchCandidate,
  isBenchCandidate,
  type BenchCandidate,
} from "./candidates.ts";
import { playWithCpu } from "./game.ts";

type Result = {
  seed: number;
  table: BenchCandidate[];
  ranks: number[];
  stones: number[];
  moves: number;
  ms: number;
};

function permutations<T>(values: readonly T[]): T[][] {
  if (!values.length) return [[]];
  return values.flatMap((value, index) =>
    permutations(values.filter((_, other) => index !== other)).map((tail) => [value, ...tail]),
  );
}

function playGame(seed: number, table: BenchCandidate[]): Result {
  const start = performance.now();
  const turns = playWithCpu("singles", seed, (view, seat, random) =>
    chooseBenchCandidate(table[seat]!, view, seat, random),
  );
  let next = turns.next();
  while (!next.done) next = turns.next();
  const state = next.value;
  const outcome = fourReversi.outcome(state);
  if (!outcome) throw new Error(`対局が終局しませんでした: ${seed}`);
  return {
    seed,
    table,
    ranks: seats.map((seat) => outcome.placements.find((entry) => entry.seat === seat)!.rank),
    stones: seats.map((seat) => outcome.detail.stones[seat]!),
    moves: state.moveCount,
    ms: performance.now() - start,
  };
}

function readJournal(path: string, tableFor: (seed: number) => BenchCandidate[] | undefined) {
  const results = new Map<number, Result>();
  if (!existsSync(path)) return results;
  const contents = readFileSync(path, "utf8");
  const lines = contents.split("\n");
  if (lines.at(-1) === "") lines.pop();
  let offset = 0;
  for (const [index, line] of lines.entries()) {
    let result: Result;
    try {
      result = JSON.parse(line) as Result;
    } catch (error) {
      if (index !== lines.length - 1) throw error;
      // 中断した追記を消し、次の追記で行がつながらないようにする。
      truncateSync(path, offset);
      return results;
    }
    offset += Buffer.byteLength(line) + 1;
    if (
      !Number.isSafeInteger(result?.seed) ||
      !Array.isArray(result.table) ||
      result.table.length !== seats.length ||
      !result.table.every(isBenchCandidate) ||
      !Array.isArray(result.ranks) ||
      result.ranks.length !== seats.length ||
      !result.ranks.every((rank) => Number.isInteger(rank) && rank >= 1 && rank <= seats.length) ||
      !Array.isArray(result.stones) ||
      result.stones.length !== seats.length ||
      !result.stones.every((count) => Number.isInteger(count) && count >= 0 && count <= 64) ||
      !Number.isInteger(result.moves) ||
      result.moves < 0 ||
      !Number.isFinite(result.ms) ||
      result.ms < 0
    )
      throw new Error(`対局記録の ${index + 1} 行目が正しくありません`);
    const expected = tableFor(result.seed);
    if (!expected) continue;
    if (result.table.some((name, seat) => name !== expected[seat]))
      throw new Error(`種 ${result.seed} の席順が今回の指定と違います`);
    results.set(result.seed, result);
  }
  if (contents && !contents.endsWith("\n")) appendFileSync(path, "\n");
  return results;
}

function estimate(values: readonly number[], min: number, max: number) {
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const variance =
    values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (values.length - 1);
  const halfWidth = 1.96 * Math.sqrt(variance / values.length);
  return { mean, confidence95: [Math.max(min, mean - halfWidth), Math.min(max, mean + halfWidth)] };
}

const args = process.argv.slice(2);
if (args.includes("--help")) {
  console.log(
    "rated-match mixed <three or four comma-separated candidates> <games> <start-seed> [parallel] [--anchor C=25] --out <path>",
  );
  console.log("rated-match versus <upper> <lower> <games> <start-seed> [parallel] --out <path>");
  console.log(`候補: ${Object.keys(benchCandidates).join(", ")}`);
  process.exit(0);
}

const positional: string[] = [];
const anchors = new Map<string, number>();
let out: string | undefined;
for (let index = 0; index < args.length; index++) {
  const arg = args[index]!;
  if (arg === "--anchor") {
    const [name, value, extra] = (args[++index] ?? "").split("=");
    if (
      !name ||
      !value?.trim() ||
      extra !== undefined ||
      !Number.isFinite(Number(value)) ||
      anchors.has(name)
    )
      throw new Error("--anchor は候補=μ の形で指定してください");
    anchors.set(name, Number(value));
  } else if (arg === "--out") {
    if (out) throw new Error("--out は 1 回だけ指定してください");
    out = args[++index];
    if (!out || out.startsWith("--")) throw new Error("--out に書き出すパスが必要です");
  } else if (arg.startsWith("--")) {
    throw new Error(`不明なオプションです: ${arg}`);
  } else {
    positional.push(arg);
  }
}
if (!out) throw new Error("--out に書き出すパスが必要です");
const [mode, first, ...rest] = positional;
if ((mode !== "mixed" && mode !== "versus") || !first)
  throw new Error("rated-match --help を参照してください");
const requested = mode === "mixed" ? first.split(",") : [first, rest.shift() ?? ""];
const names = requested.filter(isBenchCandidate);
if (
  names.length !== requested.length ||
  new Set(names).size !== names.length ||
  (mode === "mixed" && names.length !== 3 && names.length !== 4) ||
  (mode === "versus" && anchors.size > 0) ||
  [...anchors.keys()].some((name) => !requested.includes(name))
)
  throw new Error("候補かオプションが正しくありません。rated-match --help を参照してください");

const tables =
  mode === "versus"
    ? seats.map((upper) => seats.map((seat) => names[Number(seat !== upper)]!))
    : names.length === 3
      ? names.flatMap((name) => [
          ...new Map(
            permutations([...names, name]).map((table) => [table.join(","), table]),
          ).values(),
        ])
      : permutations(names);
const [count, seed, parallel] = [
  Number(rest[0]),
  Number(rest[1]),
  Number(rest[2] ?? availableParallelism()),
];
if (
  rest.length > 3 ||
  rest.some((arg) => !arg.trim()) ||
  ![count, seed, seed + count - 1, parallel].every(Number.isSafeInteger) ||
  count < tables.length ||
  count % tables.length !== 0 ||
  parallel < 1
)
  throw new Error(
    `局数は ${tables.length} の正の倍数、種は整数、並列数は正の整数で指定してください`,
  );

const tableFor = (gameSeed: number) =>
  gameSeed >= seed && gameSeed < seed + count
    ? tables[(gameSeed - seed) % tables.length]
    : undefined;

if (process.send) {
  process.once("message", (pending: number[]) => {
    for (const gameSeed of pending) process.send!(playGame(gameSeed, tableFor(gameSeed)!));
    process.disconnect!();
  });
} else {
  const journal = out;
  const results = readJournal(journal, tableFor);
  const pending = Array.from({ length: count }, (_, index) => seed + index).filter(
    (gameSeed) => !results.has(gameSeed),
  );
  const workers = Math.min(pending.length, parallel);
  const groups = Array.from({ length: workers }, () => [] as number[]);
  for (const [index, gameSeed] of pending.entries()) groups[index % workers]!.push(gameSeed);
  const children = groups.map(() => fork(new URL(import.meta.url), args));
  try {
    await Promise.all(
      children.map(
        (child, index) =>
          new Promise<void>((resolve, reject) => {
            const group = groups[index]!;
            let received = 0;
            child.on("message", (data) => {
              const result = data as Result;
              try {
                appendFileSync(journal, JSON.stringify(result) + "\n");
                results.set(result.seed, result);
                received++;
              } catch (error) {
                reject(error);
              }
            });
            child.on("error", reject);
            child.on("close", (code, signal) => {
              if (code === 0 && received === group.length) resolve();
              else reject(new Error(`対局の子プロセス ${index} が終了しました: ${code ?? signal}`));
            });
            child.send(group);
          }),
      ),
    );
  } finally {
    for (const child of children) if (child.connected) child.kill();
  }

  const games = [...results.values()].toSorted((a, b) => a.seed - b.seed);
  const summary = {
    mode,
    games: games.length,
    startSeed: seed,
    meanMs: games.reduce((sum, result) => sum + result.ms, 0) / games.length,
  };
  if (mode === "versus") {
    const ranks = games.map(
      ({ table, ranks: tableRanks }) => tableRanks[table.indexOf(names[0]!)]!,
    );
    const scores = games.map(({ ranks: tableRanks }, index) =>
      ranks[index] === 1 ? 1 / tableRanks.filter((rank) => rank === 1).length : 0,
    );
    const score = estimate(scores, 0, 1);
    const rank = estimate(ranks, 1, seats.length);
    const rankCounts = Object.fromEntries(
      seats.map((seat) => [seat + 1, ranks.filter((value) => value === seat + 1).length]),
    );
    console.log(
      JSON.stringify(
        {
          ...summary,
          upper: names[0],
          lower: names[1],
          meanScore: score.mean,
          confidence95: score.confidence95,
          rankCounts,
          meanRank: rank.mean,
          rankConfidence95: rank.confidence95,
        },
        null,
        2,
      ),
    );
  } else {
    const placements = games.map(({ table, ranks }) =>
      table.map((name, seat) => ({ name, rank: ranks[seat]! })),
    );
    const fitted = fitSkillTiers(placements, {
      ...(anchors.size ? { anchors: Object.fromEntries(anchors) } : { anchor: names[0]! }),
      seed,
    });
    const candidates = fitted.map((tier) => {
      const appearances = placements.flatMap((game) =>
        game.filter(({ name }) => name === tier.name),
      );
      return {
        ...tier,
        meanRank: appearances.reduce((sum, { rank }) => sum + rank, 0) / appearances.length,
        firstRate: appearances.filter(({ rank }) => rank === 1).length / appearances.length,
        publicRating: 1500 + 50 * (tier.mu - 25),
      };
    });
    console.log(JSON.stringify({ ...summary, candidates }, null, 2));
  }
}
