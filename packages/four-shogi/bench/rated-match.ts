import { fork } from "node:child_process";
import { appendFileSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { fitSkillTiers, type CalibrationGame } from "@tetraboard/rating/calibration";
import { sides } from "../src/engine/types.ts";
import { benchCandidates, chooseBenchCandidate, isBenchCandidate } from "./candidates.ts";
import { matchScore, playWithCpu } from "./game.ts";

type Result = {
  seed: number;
  placements: CalibrationGame;
  unfinished: boolean;
  score: number;
  seat: number;
  moves: number;
};

function permutations<T>(values: readonly T[]): T[][] {
  if (!values.length) return [[]];
  return values.flatMap((value, index) =>
    permutations(values.filter((_, other) => index !== other)).map((tail) => [value, ...tail]),
  );
}

const args = process.argv.slice(2);
if (args.includes("--help")) {
  console.log(
    "rated-match mixed <three or four candidates> <games> <start-seed> [parallel] [--anchor C=25] [--out <path>]",
  );
  console.log("rated-match versus <upper> <lower> <games> <start-seed> [parallel] [--out <path>]");
  console.log(`候補: ${Object.keys(benchCandidates).join(", ")}`);
  console.log("旧版との比較を含む基準の μ は、ADR 0064 の決定 6 の当てはめで求めた値です。");
  process.exit(0);
}

const positional: string[] = [];
const anchors = new Map<string, number>();
let out: string | undefined;
let worker: number | undefined;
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
    out = args[++index];
    if (!out || out.startsWith("--")) throw new Error("--out に書き出すパスが必要です");
  } else if (arg === "--worker") {
    worker = Number(args[++index]);
  } else {
    positional.push(arg);
  }
}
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
    ? sides.map((_side, index) => sides.map((_, seat) => names[Number(seat !== index)]!))
    : names.length === 3
      ? names.flatMap((name) => permutations([...names, name]))
      : permutations(names);
const [count, seed, parallel] = [
  Number(rest[0]),
  Number(rest[1]),
  Number(rest[2] ?? availableParallelism()),
];
if (
  rest.length > 3 ||
  ![count, seed, seed + count - 1, parallel].every(Number.isSafeInteger) ||
  count < tables.length ||
  count % tables.length !== 0 ||
  parallel < 1
)
  throw new Error(
    `局数は ${tables.length} の正の倍数、種は整数、並列数は正の整数で指定してください`,
  );

const workers = Math.min(count, parallel);
if (worker !== undefined) {
  if (!Number.isSafeInteger(worker) || worker < 0 || worker >= workers)
    throw new Error("対局の子プロセスの番号が正しくありません");
  for (let index = worker; index < count; index += workers) {
    const table = tables[index % tables.length]!;
    const gameSeed = seed + index;
    const turns = playWithCpu(
      "singles",
      true,
      gameSeed,
      400,
      (view, seat, random) => chooseBenchCandidate(view, seat, table[seat]!, random).action,
    );
    let next = turns.next();
    while (!next.done) next = turns.next();
    const state = next.value;
    const unfinished = state.status !== "finished";
    const official = state.result?.mode === "singles" ? state.result.standings : state.eliminations;
    // 打ち切り時は残った席を同率 1 位とし、脱落した席は確定した順位を使う。
    const placements = sides.map((side, seat) => ({
      name: table[seat]!,
      rank: official.find((entry) => entry.side === side)?.rank ?? 1,
    }));
    const seat = index % sides.length;
    const result: Result = {
      seed: gameSeed,
      placements,
      unfinished,
      score: matchScore(state, seat),
      seat,
      moves: state.moveNumber,
    };
    process.send!(result);
  }
  process.disconnect!();
} else {
  const journal = mode === "versus" ? out : undefined;
  if (journal) appendFileSync(journal, "");
  const groups = await Promise.all(
    Array.from(
      { length: workers },
      (_, index) =>
        new Promise<Result[]>((resolve, reject) => {
          const child = fork(import.meta.filename, [...args, "--worker", String(index)]);
          const results: Result[] = [];
          child.on("message", (data) => {
            const result = data as Result;
            results.push(result);
            if (journal) appendFileSync(journal, JSON.stringify(result) + "\n");
          });
          child.on("error", reject);
          child.on("exit", (code, signal) => {
            if (code === 0 && results.length === Math.ceil((count - index) / workers))
              resolve(results);
            else reject(new Error(`対局の子プロセス ${index} が終了しました: ${code ?? signal}`));
          });
        }),
    ),
  );
  const results = groups.flat().toSorted((a, b) => a.seed - b.seed);
  const unfinished = results.filter((result) => result.unfinished).length;
  const summary = {
    mode,
    games: count,
    startSeed: seed,
    unfinished,
    unfinishedRate: unfinished / count,
  };
  if (mode === "versus") {
    const mean = results.reduce((sum, { score }) => sum + score, 0) / count;
    const variance = results.reduce((sum, { score }) => sum + (score - mean) ** 2, 0) / (count - 1);
    const halfWidth = 1.96 * Math.sqrt(variance / count);
    const rankCounts: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
    let rankSum = 0;
    for (const { placements, seat } of results) {
      const { rank } = placements[seat]!;
      rankCounts[rank]!++;
      rankSum += rank;
    }
    console.log(
      JSON.stringify(
        {
          ...summary,
          upper: names[0],
          lower: names[1],
          meanScore: mean,
          confidence95: [Math.max(0, mean - halfWidth), Math.min(1, mean + halfWidth)],
          rankCounts,
          meanRank: rankSum / count,
        },
        null,
        2,
      ),
    );
  } else {
    if (out)
      writeFileSync(
        out,
        results
          .map(({ score: _score, seat: _seat, moves: _moves, ...game }) => JSON.stringify(game))
          .join("\n") + "\n",
      );
    const fitted = fitSkillTiers(
      results.map(({ placements }) => placements),
      {
        ...(anchors.size ? { anchors: Object.fromEntries(anchors) } : {}),
        anchor: names[Math.floor((names.length - 1) / 2)],
        seed,
      },
    );
    const candidates = fitted.map((tier) => {
      const appearances = results.flatMap(({ placements }) =>
        placements.filter(({ name }) => name === tier.name),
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
