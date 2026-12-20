import { seededRandom, type Seat } from "@tetraboard/game-core";
import type { CpuLevel } from "../src/cpu/choose.ts";
import { gomoku, legalMoves, type GomokuState, type GomokuView } from "../src/index.ts";
import { chooseSimple } from "./simple.ts";

export type BenchLevel = -1 | 0 | CpuLevel;
type Turn = { view: GomokuView; seat: Seat };

export function* play(
  seed: number,
  levelFor: (seat: Seat) => BenchLevel,
  forbiddenRules = true,
): Generator<Turn, GomokuState> {
  const random = seededRandom(seed);
  const context = { now: 0, random };
  const initial = gomoku.initialState({ ...gomoku.defaultSettings, forbiddenRules }, 2);
  // 色の割り当てを固定し、計測側を色またはチームごとに回す。
  let state = gomoku.apply(initial, { type: "started", at: 0, black: 0 });
  while (state.turn !== null) {
    const seat = state.turn;
    const view = gomoku.view(state, { kind: "seat", seat });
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
          : gomoku.cpu!.choose(view, seat, level, random);
    if (!action) throw new Error(`No CPU action at seed ${seed}, ply ${state.moveCount}`);
    const decision = gomoku.decide(state, seat, action, context);
    if (!decision.ok) throw new Error(`Seed ${seed}, ply ${state.moveCount}: ${decision.reason}`);
    state = decision.events.reduce(gomoku.apply, state);
  }
  return state;
}

export function matchScore(state: GomokuState, seat: Seat): number {
  const outcome = gomoku.outcome(state);
  if (!outcome) throw new Error("Match did not finish");
  const first = outcome.placements.filter(({ rank }) => rank === 1);
  return first.some((entry) => entry.seat === seat) ? 1 / first.length : 0;
}
