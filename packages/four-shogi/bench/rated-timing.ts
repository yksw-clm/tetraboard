import { toEngine } from "../src/action.ts";
import { evaluate } from "../src/cpu/evaluate.ts";
import { createDeepEvaluator } from "../src/cpu/fast/evaluate.ts";
import { FastPosition, FastWork } from "../src/cpu/fast/position.ts";
import { applyLegalMove, getLegalMoves } from "../src/engine/transition.ts";
import { ratedCandidates } from "../src/rated-cpu/index.ts";
import { benchCandidates, chooseBenchCandidate, isBenchCandidate } from "./candidates.ts";
import { ratedCorpus } from "./rated-corpus.ts";
import { measureAction, summarizeMeasurements } from "./measure.ts";

const args = process.argv.slice(2);
const expansion = args.includes("--expansion");
const names = args.filter((arg) => !["--rated", "--quick", "--expansion"].includes(arg));
if (!names.every(isBenchCandidate))
  throw new Error(
    `候補が正しくありません。timing --rated [--quick] [--expansion] [${Object.keys(benchCandidates).join(" ")}]`,
  );
const candidates =
  names.length || expansion ? names : Object.keys(ratedCandidates).filter(isBenchCandidate);
const quick = args.includes("--quick");
const corpus = ratedCorpus(quick);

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

for (const candidate of candidates) {
  const measurements = corpus.flatMap(({ view, seat }) =>
    measureAction((random) => chooseBenchCandidate(view, seat, candidate, random)),
  );
  console.log(
    JSON.stringify({
      candidate,
      positions: corpus.length,
      samples: measurements.length,
      ...summarizeMeasurements(measurements),
    }),
  );
}
