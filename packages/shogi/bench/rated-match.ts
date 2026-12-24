import { ratedQueueSettings } from "../../rating/src/public.ts";
import { seededRandom, type Seat } from "@tetraboard/game-core";
import { shogi, type ShogiAction, type ShogiView } from "../src/index.ts";
import {
  chooseRatedCandidate,
  ratedCandidates,
  type RatedCandidate,
} from "../src/rated-cpu/index.ts";
import {
  appendJsonLine,
  engineSpec,
  numberArg,
  openUsi,
  resumeJsonLines,
  toUsiAction,
} from "./usi.ts";

type Move =
  | { action: ShogiAction | null; depth?: number; work?: number }
  | { terminal: "resign" | "win" };
type Player = {
  newGame(): void;
  move(view: ShogiView, seat: Seat, moves: string[], random: () => number): Move | Promise<Move>;
  close(): void;
};

async function makePlayer(spec: string): Promise<Player> {
  if (Object.hasOwn(ratedCandidates, spec)) {
    return {
      newGame() {},
      move: (view, seat, _moves, random) =>
        chooseRatedCandidate(view, seat, spec as RatedCandidate, random),
      close() {},
    };
  }
  const engine = await openUsi(engineSpec(spec));
  return {
    ...engine,
    async move(view, _seat, moves) {
      const { best } = await engine.think(moves);
      if (best === "resign" || best === "win") return { terminal: best };
      return { action: view.legalActions.find((action) => toUsiAction(action) === best) ?? null };
    },
  };
}

const [a, b, gamesArg, seedArg, out] = process.argv.slice(2);
if (!a || !b || !out)
  throw new Error("段か USI の設定を 2 つと、局数・種・出力先を指定してください");
const games = numberArg(gamesArg, "games", 1);
const firstSeed = numberArg(seedArg, "seed", 0);
const done = new Set(
  resumeJsonLines<{ a: string; b: string; seed: number }>(out)
    .filter((record) => record.a === a && record.b === b)
    .map(({ seed }) => seed),
);

function stats() {
  return { sum: 0, max: 0, count: 0, depth: 0, work: 0 };
}
function report(stat: ReturnType<typeof stats>) {
  return {
    avg: stat.sum / Math.max(1, stat.count),
    max: stat.max,
    depth: stat.depth / Math.max(1, stat.count),
    work: stat.work,
  };
}

const playerA = await makePlayer(a);
let playerB: Player | undefined;
try {
  playerB = await makePlayer(b);
  for (let game = 0; game < games; game++) {
    const seed = firstSeed + game;
    if (done.has(seed)) continue;
    const random = seededRandom(seed);
    const context = { now: 0, random };
    const aSeat = seed % 2;
    playerA.newGame();
    playerB.newGame();
    let state = shogi.apply(shogi.initialState(ratedQueueSettings.shogi.settings, 2), {
      type: "started",
      at: 0,
      sides: ["south", "north"],
    });
    const moves: string[] = [];
    const ta = stats();
    const tb = stats();
    let terminal: { score: number; reason: string } | undefined;
    while (state.status === "playing") {
      const seat = state.turn === "south" ? 0 : 1;
      const view = shogi.view(state, { kind: "seat", seat });
      const isA = seat === aSeat;
      const start = performance.now();
      const result = await (isA ? playerA : playerB).move(view, seat, moves, random);
      const ms = performance.now() - start;
      const stat = isA ? ta : tb;
      stat.sum += ms;
      stat.max = Math.max(stat.max, ms);
      stat.count++;
      if ("terminal" in result) {
        terminal = { score: (result.terminal === "win") === isA ? 1 : 0, reason: result.terminal };
        break;
      }
      const { action, depth, work } = result;
      if (!action) throw new Error("手がありません: seed " + seed + ", " + moves.join(" "));
      stat.depth += depth ?? 0;
      stat.work = Math.max(stat.work, work ?? 0);
      const decision = shogi.decide(state, seat, action, context);
      if (!decision.ok)
        throw new Error(decision.reason + ": seed " + seed + ", " + moves.join(" "));
      state = decision.events.reduce(shogi.apply, state);
      if (action.type === "move" || action.type === "drop") moves.push(toUsiAction(action));
    }
    const winner = state.result?.winner;
    appendJsonLine(out, {
      a,
      b,
      seed,
      aSeat,
      moves,
      plies: state.moveNumber,
      score: terminal?.score ?? (winner == null ? 0.5 : winner === state.sides?.[aSeat] ? 1 : 0),
      reason: terminal?.reason ?? state.result?.reason,
      ta: report(ta),
      tb: report(tb),
    });
  }
} finally {
  playerB?.close();
  playerA.close();
}
