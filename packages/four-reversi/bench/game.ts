import { seededRandom, type Seat } from "@tetraboard/game-core";
import type { FourReversiAction } from "../src/game.ts";
import type { CpuLevel } from "../src/cpu/choose.ts";
import { fourReversi, type FourReversiState, type FourReversiView } from "../src/index.ts";
import { colors, seats } from "../src/turn.ts";

export type BenchLevel = 0 | CpuLevel;
type Turn = { view: FourReversiView; seat: Seat };

export function* play(
  mode: FourReversiState["mode"],
  seed: number,
  levelFor: (seat: Seat) => BenchLevel,
  forfeitAt?: number,
): Generator<Turn, FourReversiState> {
  return yield* playWithCpu(
    mode,
    seed,
    (view, seat, random) => {
      const level = levelFor(seat);
      return level === 0
        ? { type: "place", ...view.legalMoves[Math.floor(random() * view.legalMoves.length)]! }
        : fourReversi.cpu!.choose(view, seat, level, random);
    },
    forfeitAt,
  );
}

export function* playWithCpu(
  mode: FourReversiState["mode"],
  seed: number,
  choose: (view: FourReversiView, seat: Seat, random: () => number) => FourReversiAction | null,
  forfeitAt?: number,
): Generator<Turn, FourReversiState> {
  const random = seededRandom(seed);
  const context = { now: 0, random };
  const initial = fourReversi.initialState({ ...fourReversi.defaultSettings, mode }, 4);
  // 色の割り当てを固定し、計測側を色またはチームごとに回す。
  let state = fourReversi.apply(initial, { type: "started", at: 0, colors });
  while (state.turn !== null) {
    const seat = state.turn;
    if (state.moveCount === forfeitAt && state.eliminated.length === 0) {
      const leaving = seats[(seat + 1) % seats.length]!;
      state = fourReversi.forfeit(state, leaving, "left", context).reduce(fourReversi.apply, state);
      continue;
    }
    const view = fourReversi.view(state, { kind: "seat", seat });
    yield { view, seat };
    const action = choose(view, seat, random);
    if (!action) throw new Error(`No CPU action at seed ${seed}, ply ${state.moveCount}`);
    const decision = fourReversi.decide(state, seat, action, context);
    if (!decision.ok) throw new Error(`Seed ${seed}, ply ${state.moveCount}: ${decision.reason}`);
    state = decision.events.reduce(fourReversi.apply, state);
  }
  return state;
}

export function matchScore(state: FourReversiState, seat: Seat): number {
  const outcome = fourReversi.outcome(state);
  if (!outcome) throw new Error("Match did not finish");
  const first = outcome.placements.filter(({ rank }) => rank === 1);
  if (state.mode === "doubles") {
    if (first.length === seats.length) return 0.5;
    return Number(first.some((entry) => entry.team === seat));
  }
  return first.some((entry) => entry.seat === seat) ? 1 / first.length : 0;
}
