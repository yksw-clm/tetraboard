import { createInitialState } from "../src/engine/game.ts";
import type { Cell, ShogiState } from "../src/engine/types.ts";
const initial = () => createInitialState();
export function position(
  entries: readonly (readonly [number, number, NonNullable<Cell>])[] = [],
): ShogiState {
  const state = initial(),
    board: Cell[][] = Array.from({ length: 9 }, () => Array<Cell>(9).fill(null));
  board[8]![4] = { id: 1, side: "south", kind: "king", promoted: false };
  board[0]![4] = { id: 2, side: "north", kind: "king", promoted: false };
  for (const [x, y, p] of entries) board[y]![x] = p;
  return { ...state, board, nextPieceId: 100 };
}

export function entering(count = 10, points = 31): ShogiState {
  const s = position(),
    board = s.board.map((r) => [...r]);
  board[8]![4] = null;
  board[0]![4] = null;
  board[1]![4] = { id: 1, side: "south", kind: "king", promoted: false };
  board[8]![8] = { id: 2, side: "north", kind: "king", promoted: false };
  for (let n = 0; n < count; n++) {
    const x = n % 9,
      y = Math.floor(n / 9);
    board[y]![x] = { id: n + 3, side: "south", kind: "gold", promoted: false };
  }
  return {
    ...s,
    board,
    hands: {
      ...s.hands,
      south: { ...s.hands.south, pawn: points - count },
      north: { ...s.hands.north, pawn: 24 },
    },
  };
}
