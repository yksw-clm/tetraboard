import { seededRandom, type Seat } from "@tetraboard/game-core";
import type { CpuLevel } from "../src/cpu/choose.ts";
import { reversi, type ReversiState, type ReversiView } from "../src/index.ts";

export type BenchLevel = 0 | CpuLevel;
type Turn = { view: ReversiView; seat: Seat };

export function* play(
  seed: number,
  levelFor: (seat: Seat) => BenchLevel,
): Generator<Turn, ReversiState> {
  const random = seededRandom(seed);
  const context = { now: 0, random };
  const initial = reversi.initialState(reversi.defaultSettings, 2);
  // 色の割り当てを固定し、計測側を色またはチームごとに回す。
  let state = reversi.apply(initial, { type: "started", at: 0, black: 0 });
  while (state.turn !== null) {
    const seat = state.turn;
    const view = reversi.view(state, { kind: "seat", seat });
    yield { view, seat };
    const level = levelFor(seat);
    const action =
      level === 0
        ? {
            type: "place" as const,
            ...view.legalMoves[Math.floor(random() * view.legalMoves.length)]!,
          }
        : reversi.cpu!.choose(view, seat, level, random);
    if (!action) throw new Error(`No CPU action at seed ${seed}, ply ${state.moveCount}`);
    const decision = reversi.decide(state, seat, action, context);
    if (!decision.ok) throw new Error(`Seed ${seed}, ply ${state.moveCount}: ${decision.reason}`);
    state = decision.events.reduce(reversi.apply, state);
  }
  return state;
}

export function matchScore(state: ReversiState, seat: Seat): number {
  const outcome = reversi.outcome(state);
  if (!outcome) throw new Error("Match did not finish");
  const first = outcome.placements.filter(({ rank }) => rank === 1);
  return first.some((entry) => entry.seat === seat) ? 1 / first.length : 0;
}
