import { seededRandom, type Seat } from "@tetraboard/game-core";
import { shogi, type CpuLevel, type ShogiState, type ShogiView } from "../src/index.ts";
import { MOVE_LIMIT } from "../src/engine/adjudication.ts";
import { chooseSimple } from "./simple.ts";

/** 0 は一様な乱数、-1 は簡単な読みの相手（simple.ts）。 */
export type BenchLevel = -1 | 0 | CpuLevel;
export type Turn = { view: ShogiView; seat: Seat };

export function* play(
  seed: number,
  levelFor: (seat: Seat) => BenchLevel,
): Generator<Turn, ShogiState> {
  const random = seededRandom(seed);
  const context = { now: 0, random };
  const initial = shogi.initialState(shogi.defaultSettings, 2);
  let state = shogi.apply(initial, { type: "started", at: 0, sides: ["south", "north"] });
  while (state.status === "playing" && state.moveNumber < MOVE_LIMIT) {
    const seat = state.turn === "south" ? 0 : 1;
    const view = shogi.view(state, { kind: "seat", seat });
    yield { view, seat };
    const level = levelFor(seat);
    const action =
      level === 0
        ? view.legalActions[Math.floor(random() * view.legalActions.length)]
        : level === -1
          ? chooseSimple(view, random)
          : shogi.cpu!.choose(view, seat, level, random);
    if (!action) throw new Error(`No CPU action at seed ${seed}, ply ${state.moveNumber}`);
    const decision = shogi.decide(state, seat, action, context);
    if (!decision.ok) throw new Error(`Seed ${seed}, ply ${state.moveNumber}: ${decision.reason}`);
    state = decision.events.reduce(shogi.apply, state);
  }
  return state;
}

export function matchScore(state: ShogiState, seat: Seat): number {
  if (state.status === "playing") {
    if (state.moveNumber === MOVE_LIMIT) return 0.5;
    throw new Error("Match did not finish");
  }
  if (state.result.winner === null) return 0.5;
  return state.sides?.[seat] === state.result.winner ? 1 : 0;
}
