import { readSearchProgress } from "../src/cpu/choose.ts";
import type { MctsChoice } from "../src/cpu/mcts.ts";
import { chooseGuardedMcts } from "../src/rated-cpu/index.ts";
import { readWork } from "../src/work.ts";
import { benchCandidates, chooseBenchCandidate, isBenchCandidate } from "./candidates.ts";
import { play } from "./game.ts";
import { measureAction } from "./measure.ts";

const args = process.argv.slice(2);
const usage = `rated-timing <comma-separated candidates> [--help]\n候補: ${Object.keys(benchCandidates).join(", ")}`;
if (args.includes("--help")) {
  console.log(usage);
  process.exit(0);
}
const names = args[0]?.split(",") ?? [];
if (args.length !== 1 || !names.every(isBenchCandidate) || new Set(names).size !== names.length)
  throw new Error(usage);

const corpus = [99, 101, 105, 107, 109, 113].flatMap((seed) => {
  const turns = [...play("singles", seed, () => 3)];
  const last = turns.length - 1;
  return [0, 7, 18, 27, 36, 43, 50, 53].map((ply) => turns[Math.round((ply * last) / 53)]!);
});

for (const candidate of names) {
  const config = benchCandidates[candidate];
  const mcts = typeof config !== "number" && config.shape === "mcts";
  const measurements = corpus.flatMap(({ view, seat }) => {
    if (mcts) {
      let choice: MctsChoice;
      return measureAction(
        (random) => {
          choice = chooseGuardedMcts(view, seat, config, candidate, random);
        },
        () => ({ work: choice.work, search: { ...choice, depth: 0, endgame: "not_attempted" } }),
      );
    }
    return measureAction(
      (random) => chooseBenchCandidate(candidate, view, seat, random),
      () => ({
        work: readWork(),
        search:
          candidate === "R"
            ? { depth: 0, shortcut: null, endgame: "not_attempted" }
            : readSearchProgress(),
      }),
    );
  });
  const times = measurements.map(({ ms }) => ms).toSorted((a, b) => a - b);
  const positions = measurements.filter((_, index) => index % 5 === 0);
  const depthCounts: Record<number, number> = {};
  let attempted = 0;
  let completed = 0;
  for (const { search } of positions) {
    if (search.shortcut === null && (search.iterations ?? 0) === 0)
      depthCounts[search.depth] = (depthCounts[search.depth] ?? 0) + 1;
    if (search.endgame !== "not_attempted") attempted++;
    if (search.endgame === "complete") completed++;
  }
  console.log(
    JSON.stringify({
      candidate,
      positions: corpus.length,
      samples: times.length,
      meanMs: times.reduce((sum, time) => sum + time, 0) / times.length,
      p95Ms: times[Math.ceil(times.length * 0.95) - 1],
      maxMs: times.at(-1),
      maxWork: Math.max(...measurements.map(({ work }) => work)),
      ...(mcts
        ? {
            mcts: {
              meanIterations:
                measurements.reduce((sum, { search }) => sum + (search.iterations ?? 0), 0) /
                times.length,
              minIterations: Math.min(
                ...measurements
                  .filter(({ search }) => search.shortcut === null)
                  .map(({ search }) => search.iterations ?? 0),
              ),
              maxIterations: Math.max(...measurements.map(({ search }) => search.iterations ?? 0)),
              meanNodes:
                measurements.reduce((sum, { search }) => sum + (search.nodes ?? 0), 0) /
                times.length,
              maxNodes: Math.max(...measurements.map(({ search }) => search.nodes ?? 0)),
            },
          }
        : {
            depthCounts,
            endgame: {
              attempted,
              completed,
              completionRate: attempted ? completed / attempted : null,
            },
          }),
    }),
  );
}
