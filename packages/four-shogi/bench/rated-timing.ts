import { toEngine } from "../src/action.ts";
import { evaluate } from "../src/cpu/evaluate.ts";
import { createDeepEvaluator } from "../src/cpu/fast/evaluate.ts";
import { FastPosition, FastWork } from "../src/cpu/fast/position.ts";
import { applyLegalMove, getLegalMoves } from "../src/engine/transition.ts";
import { chooseDeepWithWork } from "../src/cpu/deep.ts";
import { fourShogi } from "../src/index.ts";
import {
  chooseRatedCandidate,
  ratedCandidates,
  type RatedCandidate,
} from "../src/rated-cpu/index.ts";
import { heavyCpuPosition } from "../test/cpu-helpers.ts";
import { playWithCpu } from "./game.ts";
import { measureAction } from "./measure.ts";

const args = process.argv.slice(2);
const expansion = args.includes("--expansion");
const names = args.filter((arg) => !["--rated", "--quick", "--expansion"].includes(arg));
if (names.some((name) => !Object.hasOwn(ratedCandidates, name)))
  throw new Error("timing --rated [--quick] [--expansion] [A B C D E F]");
const candidates = (names.length ? names : Object.keys(ratedCandidates)) as RatedCandidate[];
const quick = args.includes("--quick");
const corpus: { view: ReturnType<typeof fourShogi.view>; seat: number }[] = [];

function collect(
  seed: number,
  plies: readonly number[],
  candidateFor: (seat: number) => RatedCandidate,
) {
  const turns = playWithCpu("singles", true, seed, plies.at(-1)! + 1, (view, seat, random) =>
    chooseRatedCandidate(view, seat, candidateFor(seat), random),
  );
  for (const turn of turns) {
    if (plies.includes(turn.view.moveNumber)) corpus.push(turn);
    if (turn.view.moveNumber === plies.at(-1)) break;
  }
}

for (const seed of quick ? [99] : [99, 101, 105, 107, 109, 113, 115, 117]) {
  collect(seed, quick ? [5, 35] : [5, 35, 70, 100, 150, 200], () => "A");
}
for (const seed of quick ? [1038] : [1038, 1043, 1006, 1002]) {
  collect(seed, quick ? [48] : [48, 64, 80, 96, 112, 128, 140], (seat) =>
    seat === seed % 4 || seat === (seed + 1) % 4 ? "D" : "A",
  );
}
const heavy = fourShogi.view(heavyCpuPosition(), { kind: "seat", seat: 2 });
corpus.push({ view: heavy, seat: 2 });

if (expansion) {
  const states = corpus.map(
    ({
      view: {
        sides: _sides,
        clock: _clock,
        legalActions: _legal,
        forbiddenActions: _forbidden,
        lastMove,
        ...view
      },
    }) => ({
      ...view,
      repetitions: {},
      lastMove: lastMove && { ...lastMove, action: toEngine(lastMove.action) },
    }),
  );
  const evaluateDeep = createDeepEvaluator();
  for (const implementation of ["engine", "fast"] as const) {
    const expand = () => {
      let children = 0;
      for (const state of states) {
        if (state.status !== "playing") continue;
        if (implementation === "engine") {
          const moves = getLegalMoves(state);
          for (const move of moves) evaluate(applyLegalMove(state, state.turn, move).state, 1);
          children += moves.length;
        } else {
          const position = new FastPosition(state, new FastWork());
          const moves = position.legalMoves();
          for (const move of moves) evaluateDeep(position.advance(move));
          children += moves.length;
        }
      }
      return children;
    };
    expand();
    let children = 0;
    const start = performance.now();
    for (let i = 0; i < 5; i++) children += expand();
    console.log(
      JSON.stringify({
        implementation,
        positions: states.length,
        children,
        microsecondsPerChild: ((performance.now() - start) * 1000) / children,
      }),
    );
  }
}

for (const candidate of expansion ? (names as RatedCandidate[]) : candidates) {
  const config = ratedCandidates[candidate];
  const measurements = corpus.flatMap(({ view, seat }) =>
    measureAction((random) =>
      config.shape === "deep"
        ? chooseDeepWithWork(view, seat, config, random)
        : chooseRatedCandidate(view, seat, candidate, random),
    ),
  );
  const completedDepth: Record<number, number> = {};
  for (const { depth } of measurements)
    if (depth !== undefined) completedDepth[depth] = (completedDepth[depth] ?? 0) + 1;
  const times = measurements.map(({ ms }) => ms).toSorted((a, b) => a - b);
  const work = measurements.map((sample) => sample.work);
  console.log(
    JSON.stringify({
      candidate,
      positions: corpus.length,
      samples: times.length,
      meanMs: times.reduce((sum, value) => sum + value, 0) / times.length,
      p95Ms: times[Math.ceil(times.length * 0.95) - 1],
      maxMs: times.at(-1),
      meanWork: work.reduce((sum, value) => sum + value, 0) / work.length,
      ...(config.shape === "deep" ? { completedDepth } : {}),
      maxWork: Math.max(...work),
    }),
  );
}
