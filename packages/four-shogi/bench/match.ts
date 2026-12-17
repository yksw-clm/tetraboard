import { fork } from "node:child_process";
import { availableParallelism } from "node:os";
import { fileURLToPath } from "node:url";
import type { CpuLevel } from "../src/cpu/choose.ts";
import { matchScore, play } from "./game.ts";

type Result = { score: number; unfinished: boolean; moves: number };

const args = process.argv.slice(2);
if (args.includes("--help")) {
  console.log(
    "match [singles|doubles] [level] [opponent-level] [games] [start-seed] [parallel] [on|off]",
  );
  process.exit(0);
}
const [
  mode = "singles",
  levelArg = "3",
  opponentArg = "2",
  countArg = "200",
  seedArg = "1",
  parallelArg = String(availableParallelism()),
  attackArg = "on",
] = args;
const [level, opponent] = [Number(levelArg), Number(opponentArg)];
const [count, startSeed, parallel] = [countArg, seedArg, parallelArg].map(Number) as [
  number,
  number,
  number,
];
const rotations = mode === "singles" ? 4 : 2;

function isLevel(value: number): value is CpuLevel {
  return value === 1 || value === 2 || value === 3;
}
if (
  (mode !== "singles" && mode !== "doubles") ||
  !isLevel(level) ||
  !isLevel(opponent) ||
  ![count, startSeed, startSeed + count - 1, parallel].every(Number.isSafeInteger) ||
  count < rotations ||
  count % rotations !== 0 ||
  parallel < 1 ||
  (attackArg !== "on" && attackArg !== "off")
)
  throw new Error(
    "Invalid match arguments. Use --help. Games must be a multiple of 4 (singles) or 2 (doubles).",
  );

const workers = Math.min(parallel, count);
if (args[7] === "--worker") {
  const results: Result[] = [];
  for (let index = Number(args[8]); index < count; index += workers) {
    const seat = index % rotations;
    const game = play(mode, attackArg === "on", startSeed + index, 400, (turn) =>
      (mode === "singles" ? turn === seat : turn % 2 === seat) ? level : opponent,
    );
    let next = game.next();
    while (!next.done) next = game.next();
    const state = next.value;
    results.push({
      score: matchScore(state, seat),
      unfinished: state.status !== "finished",
      moves: state.moveNumber,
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
            attackArg,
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
  const unfinished = results.filter((result) => result.unfinished).length;
  console.log(
    JSON.stringify(
      {
        mode,
        level,
        opponent,
        games: count,
        startSeed,
        threePlayerAttackProhibited: attackArg === "on",
        meanScore: mean,
        confidence95: [Math.max(0, mean - halfWidth), Math.min(1, mean + halfWidth)],
        unfinished,
        unfinishedRate: unfinished / count,
        meanMoves: results.reduce((sum, { moves }) => sum + moves, 0) / count,
      },
      null,
      2,
    ),
  );
}
