import type { DecideContext, Seat } from "@tetraboard/game-core";
import {
  fourReversi,
  type Board,
  type Color,
  type FourReversiAction,
  type FourReversiEvent,
  type FourReversiState,
} from "../src/index.ts";

export const colors = ["black", "white", "red", "blue"] as const;
const symbols: Record<string, Color> = { K: "black", W: "white", R: "red", B: "blue" };
export const spectator = { kind: "spectator" } as const;
export const ctx = (now: number, random = 0): DecideContext => ({ now, random: () => random });
export const place = (x: number, y: number): FourReversiAction => ({ type: "place", x, y });

export function started(settings = fourReversi.defaultSettings): FourReversiState {
  return fourReversi.apply(fourReversi.initialState(settings, 4), {
    type: "started",
    at: 0,
    colors,
  });
}

export const applyAll = (
  state: FourReversiState,
  events: readonly FourReversiEvent[],
): FourReversiState => events.reduce(fourReversi.apply, state);

/** 8 行の文字列から盤を作り、色を席に読み替える。 */
export function board(rows: readonly string[], assigned: readonly Color[] = colors): Board {
  if (rows.length !== 8 || rows.some((row) => !/^[KWRB.]{8}$/.test(row))) {
    throw new Error("盤は 8 × 8 で書く");
  }
  return [...rows.join("")].map((symbol) =>
    symbol === "." ? null : assigned.indexOf(symbols[symbol]!),
  );
}

export function withBoard(
  cells: Board,
  turn: Seat = 0,
  settings = fourReversi.defaultSettings,
): FourReversiState {
  const state = started(settings);
  return {
    ...state,
    board: cells,
    turn,
    clock: { ...state.clock, running: { seat: turn, since: 0 } },
  };
}

export function moveEvents(
  state: FourReversiState,
  x: number,
  y: number,
  at = 0,
): readonly FourReversiEvent[] {
  if (state.turn === null) throw new Error("手番がない");
  const result = fourReversi.decide(state, state.turn, place(x, y), ctx(at));
  if (!result.ok) throw new Error(result.reason);
  return result.events;
}

/** H8 に黒を置くと G8 の白だけが返る盤。 */
export function lastEmpty(counts: readonly number[]): Board {
  const cells = Array.from<number | null>({ length: 64 }).fill(null);
  const remaining = [...counts];
  for (const [index, seat] of [
    [61, 0],
    [54, 0],
    [55, 0],
    [62, 1],
  ] as const) {
    cells[index] = seat;
    remaining[seat]!--;
  }
  for (let index = 0; index < 63; index++) {
    if (cells[index] !== null) continue;
    const seat = remaining.findIndex((count) => count > 0);
    if (seat < 0) throw new Error("石の数が足りない");
    cells[index] = seat;
    remaining[seat]!--;
  }
  if (remaining.some((count) => count !== 0)) throw new Error("石の数が合わない");
  return cells;
}
