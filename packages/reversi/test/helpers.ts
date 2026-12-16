import type { DecideContext, Seat } from "@tetraboard/game-core";
import { reversi, type ReversiEvent, type ReversiState } from "../src/index.ts";
import type { Board } from "../src/board.ts";

export const MINUTE = 60_000;

/** 時刻 now の判定の材料。乱数は固定の値を返す。 */
export const ctx = (now: number, random = 0): DecideContext => ({ now, random: () => random });

/** 黒を席 0 にして、時刻 0 に始めた状態。 */
export function started(settings = reversi.defaultSettings): ReversiState {
  const state = reversi.initialState(settings, 2);
  return applyAll(state, reversi.setup(state, ctx(0, 0)));
}

export const applyAll = (state: ReversiState, events: readonly ReversiEvent[]): ReversiState =>
  events.reduce(reversi.apply, state);

/** 8 行の文字列から盤を作る。B は席 0（黒）、W は席 1（白）、. は空き。 */
export function board(rows: readonly string[]): Board {
  const cells = rows.join("");
  if (cells.length !== 64) throw new Error("盤は 8 × 8 で書く");
  return [...cells].map((c): Seat | null => (c === "B" ? 0 : c === "W" ? 1 : null));
}

/** 1 行目だけ書いて、残りを空きにした盤。 */
export const firstRow = (row: string): Board => board([row, ...Array<string>(7).fill("........")]);

/** 黒（席 0）の手番で、盤だけ差し替えた状態。 */
export const withBoard = (cells: Board): ReversiState => ({ ...started(), board: cells });
