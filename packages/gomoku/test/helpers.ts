import type { Seat } from "@tetraboard/game-core";
import {
  gomoku,
  SIZE,
  type Board,
  type Cell,
  type GomokuEvent,
  type GomokuState,
  type Square,
} from "../src/index.ts";

export type Point = readonly [x: number, y: number];
export const center = { x: 7, y: 7 };
export const cross = [
  [6, 7],
  [8, 7],
  [7, 6],
  [7, 8],
] as const;
export const twoFours = [
  [5, 7],
  [6, 7],
  [8, 7],
  [7, 5],
  [7, 6],
  [7, 8],
] as const;
export const overline = [
  [3, 7],
  [4, 7],
  [5, 7],
  [6, 7],
  [8, 7],
] as const;
export const threeAndFour = [...cross, [5, 5], [6, 6], [8, 8], [5, 9], [6, 8], [8, 6]] as const;

export const ctx = (now = 0, random = 0) => ({ now, random: () => random });
export const place = ({ x, y }: Square) => ({ type: "place" as const, x, y });

export function board(
  black: readonly Point[],
  white: readonly Point[] = [],
  blackSeat = 0,
): Cell[] {
  const cells = Array.from<Cell>({ length: SIZE * SIZE }).fill(null);
  for (const [x, y] of black) cells[y * SIZE + x] = blackSeat;
  for (const [x, y] of white) cells[y * SIZE + x] = 1 - blackSeat;
  return cells;
}

export function rowsBoard(rows: readonly string[]): Cell[] {
  return Array.from({ length: SIZE * SIZE }, (_, index) => {
    const symbol = rows[Math.floor(index / SIZE)]?.[index % SIZE];
    return symbol === "K" ? 0 : symbol === "W" ? 1 : null;
  });
}

export function started(black = 0, settings = gomoku.defaultSettings): GomokuState {
  return gomoku.apply(gomoku.initialState(settings, 2), { type: "started", at: 0, black });
}

export function withBoard(cells: Board, turn: Seat = 0, forbiddenRules = true): GomokuState {
  const state = started(0, { ...gomoku.defaultSettings, forbiddenRules });
  return {
    ...state,
    board: cells,
    turn,
    moveCount: cells.filter((cell) => cell !== null).length,
    clock: { ...state.clock, running: { seat: turn, since: 0 } },
  };
}

export const applyAll = (state: GomokuState, events: readonly GomokuEvent[]): GomokuState =>
  events.reduce(gomoku.apply, state);

export function moveEvents(state: GomokuState, square: Square, now = 0): readonly GomokuEvent[] {
  if (state.turn === null) throw new Error("手番がない");
  const result = gomoku.decide(state, state.turn, place(square), ctx(now));
  if (!result.ok) throw new Error(result.reason);
  return result.events;
}

export const move = (state: GomokuState, square: Square, now = 0): GomokuState =>
  applyAll(state, moveEvents(state, square, now));
