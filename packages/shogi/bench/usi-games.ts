import { seededRandom } from "@tetraboard/game-core";
import { shogi } from "../src/index.ts";
import {
  appendJsonLine,
  engineSpec,
  numberArg,
  openUsi,
  resumeJsonLines,
  toUsiAction,
  type GameSample,
} from "./usi.ts";

const [engineArg, gamesArg, seedArg, out] = process.argv.slice(2);
if (!engineArg || !out) throw new Error("USI の設定、局数、種、出力先を指定してください");
const spec = engineSpec(engineArg);
const games = numberArg(gamesArg, "games", 1);
const firstSeed = numberArg(seedArg, "seed", 0);
const done = new Set(resumeJsonLines<GameSample>(out).map(({ seed }) => seed));
const engine = await openUsi(spec);
try {
  for (let game = 0; game < games; game++) {
    const seed = firstSeed + game;
    if (done.has(seed)) continue;
    const random = seededRandom(seed);
    const context = { now: 0, random };
    engine.newGame();
    let state = shogi.apply(shogi.initialState(shogi.defaultSettings, 2), {
      type: "started",
      at: 0,
      sides: ["south", "north"],
    });
    const moves: string[] = [];
    const scores: (number | null)[] = [];
    const opening = 4 + Math.floor(random() * 7);
    let lopsided = 0;
    let adjudged: number | null = null;
    let reason = "adjudged";
    while (state.status === "playing") {
      const seat = state.turn === "south" ? 0 : 1;
      const view = shogi.view(state, { kind: "seat", seat });
      let move: string;
      let score: number | null = null;
      if (moves.length < opening) {
        const { best, candidates } = await engine.think(moves, 4000, 5);
        const top = Math.max(...candidates.map((candidate) => candidate.score));
        const near = candidates.filter((candidate) => candidate.score >= top - 150);
        move = near.length ? near[Math.floor(random() * near.length)]!.move : best;
      } else {
        const { best, candidates } = await engine.think(moves, spec.nodes, 1);
        move = best;
        score = candidates.find((candidate) => candidate.move === best)?.score ?? null;
      }
      if (move === "resign" || move === "win") {
        adjudged = (move === "win") === (seat === 0) ? 1 : 0;
        reason = move;
        break;
      }
      lopsided = score !== null && Math.abs(score) >= 3000 ? lopsided + 1 : 0;
      if (score !== null && lopsided >= 6) {
        adjudged = score > 0 === (seat === 0) ? 1 : 0;
        break;
      }
      const action = view.legalActions.find((candidate) => toUsiAction(candidate) === move);
      if (!action) throw new Error("不正な手 " + move + ": " + moves.join(" "));
      const decision = shogi.decide(state, seat, action, context);
      if (!decision.ok) throw new Error(decision.reason);
      state = decision.events.reduce(shogi.apply, state);
      moves.push(move);
      scores.push(score);
    }
    const winner = state.result?.winner;
    const result = adjudged ?? (winner == null ? 0.5 : winner === "south" ? 1 : 0);
    appendJsonLine(out, {
      seed,
      nodes: spec.nodes,
      result,
      reason: state.result?.reason ?? reason,
      moves,
      scores,
    } satisfies GameSample);
  }
} finally {
  engine.close();
}
