import { fork } from "node:child_process";
import { availableParallelism } from "node:os";
import { fileURLToPath } from "node:url";
import { matchScore, play, type BenchLevel } from "./game.ts";

type Result = { score: number; moves: number };

const args = process.argv.slice(2);
if (args.includes("--help")) {
  console.log("match [singles|doubles] [level] [opponent-level] [games] [start-seed] [parallel]");
  console.log("Levels: -1 simple, 1–3 CPU, or 0 random for the opponent.");
  process.exit(0);
}
const [
  mode = "singles",
  levelArg = "3",
  opponentArg = "2",
  countArg = "200",
  seedArg = "1",
  parallelArg = String(availableParallelism()),
] = args;
const [level, opponent] = [Number(levelArg), Number(opponentArg)];
const [count, startSeed, parallel] = [countArg, seedArg, parallelArg].map(Number) as [
  number,
  number,
  number,
];
const rotations = mode === "singles" ? 4 : 2;

function isLevel(value: number): value is BenchLevel {
  return value === -1 || value === 0 || value === 1 || value === 2 || value === 3;
}
if (
  (mode !== "singles" && mode !== "doubles") ||
  !isLevel(level) ||
  level === 0 ||
  !isLevel(opponent) ||
  ![count, startSeed, startSeed + count - 1, parallel].every(Number.isSafeInteger) ||
  count < rotations ||
  count % rotations !== 0 ||
  parallel < 1
)
  throw new Error(
    "Invalid match arguments. Use --help. Games must be a multiple of 4 (singles) or 2 (doubles).",
  );

const workers = Math.min(parallel, count);
if (args[6] === "--worker") {
  const results: Result[] = [];
  for (let index = Number(args[7]); index < count; index += workers) {
    const seat = index % rotations;
    const game = play(mode, startSeed + index, (turn) =>
      (mode === "singles" ? turn === seat : turn % 2 === seat) ? level : opponent,
    );
    let next = game.next();
    while (!next.done) next = game.next();
    const state = next.value;
    results.push({
      score: matchScore(state, seat),
      moves: state.moveCount,
    });
  }
  process.send!(results);
  process.disconnect!();
} else {
  const groups = await Promise.all(
    Array.from(
      { length: workers },
      (_, index) =>
        new Promise<Result[]>((resolve, reject) => {
          const child = fork(fileURLToPath(import.meta.url), [
            mode,
            levelArg,
            opponentArg,
            countArg,
            seedArg,
            parallelArg,
            "--worker",
            String(index),
          ]);
          let results: Result[] | undefined;
          child.on("message", (data) => {
            results = data as Result[];
          });
          child.on("error", reject);
          child.on("exit", (code, signal) => {
            if (code === 0 && results) resolve(results);
            else reject(new Error(`Match worker ${index} exited: ${code ?? signal}`));
          });
        }),
    ),
  );
  const results = groups.flat();
  const mean = results.reduce((sum, { score }) => sum + score, 0) / count;
  const variance = results.reduce((sum, { score }) => sum + (score - mean) ** 2, 0) / (count - 1);
  const halfWidth = 1.96 * Math.sqrt(variance / count);
  const losses = results
    .filter(({ score }) => score === 0)
    .map(({ moves }) => moves)
    .toSorted((a, b) => a - b);
  const wins = results.filter(({ score }) => score === 1).length;
  const middle = Math.floor(losses.length / 2);
  const medianLossMoves = losses.length
    ? (losses[middle]! + losses[Math.floor((losses.length - 1) / 2)]!) / 2
    : null;
  console.log(
    JSON.stringify(
      {
        mode,
        level,
        opponent,
        games: count,
        startSeed,
        wins,
        draws: count - wins - losses.length,
        losses: losses.length,
        meanScore: mean,
        confidence95: [Math.max(0, mean - halfWidth), Math.min(1, mean + halfWidth)],
        meanMoves: results.reduce((sum, { moves }) => sum + moves, 0) / count,
        minLossMoves: losses[0] ?? null,
        medianLossMoves,
      },
      null,
      2,
    ),
  );
}
