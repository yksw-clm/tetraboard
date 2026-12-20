import { seededRandom, type Seat } from "@tetraboard/game-core";
import type { CpuLevel } from "../src/cpu/choose.ts";
import {
  colors,
  legalMoves,
  fourGomoku,
  type FourGomokuState,
  type FourGomokuView,
} from "../src/index.ts";
import { chooseSimple } from "./simple.ts";
const seats = [0, 1, 2, 3] as const;

export type BenchLevel = -1 | 0 | CpuLevel;
type Turn = { view: FourGomokuView; seat: Seat };

export function* play(
  mode: FourGomokuState["mode"],
  seed: number,
  levelFor: (seat: Seat) => BenchLevel,
  forfeitAt?: number,
): Generator<Turn, FourGomokuState> {
  const random = seededRandom(seed);
  const context = { now: 0, random };
  const initial = fourGomoku.initialState({ ...fourGomoku.defaultSettings, mode }, 4);
  // 色の割り当てを固定し、計測側を色またはチームごとに回す。
  let state = fourGomoku.apply(initial, { type: "started", at: 0, colors });
  while (state.turn !== null) {
    const seat = state.turn;
    if (state.moveCount === forfeitAt && state.eliminated.length === 0) {
      const leaving = seats[(seat + 1) % seats.length]!;
      state = fourGomoku.forfeit(state, leaving, "left", context).reduce(fourGomoku.apply, state);
      continue;
    }
    const view = fourGomoku.view(state, { kind: "seat", seat });
    yield { view, seat };
    const level = levelFor(seat);
    const moves = level === 0 ? legalMoves(view) : [];
    const action =
      level === 0
        ? {
            type: "place" as const,
            ...moves[Math.floor(random() * moves.length)]!,
          }
        : level === -1
          ? chooseSimple(view, random)
          : fourGomoku.cpu!.choose(view, seat, level, random);
    if (!action) throw new Error(`No CPU action at seed ${seed}, ply ${state.moveCount}`);
    const decision = fourGomoku.decide(state, seat, action, context);
    if (!decision.ok) throw new Error(`Seed ${seed}, ply ${state.moveCount}: ${decision.reason}`);
    state = decision.events.reduce(fourGomoku.apply, state);
  }
  return state;
}

export function matchScore(state: FourGomokuState, seat: Seat): number {
  const outcome = fourGomoku.outcome(state);
  if (!outcome) throw new Error("Match did not finish");
  const first = outcome.placements.filter(({ rank }) => rank === 1);
  if (state.mode === "doubles") {
    if (first.length === seats.length) return 0.5;
    return Number(first.some((entry) => entry.team === seat));
  }
  return first.some((entry) => entry.seat === seat) ? 1 / first.length : 0;
}
