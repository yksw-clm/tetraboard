// 五目並べの盤と連の計算。規則の本文は docs/rules/gomoku.md にある。
//
// 連の判定は、色や席ではなく「そのマスが持ち主のものか」を返す関数で受け取る。
// 四人五目並べのダブルス（味方 2 色を混ぜた連）でも同じ形で使える（ADR 0024 の決定 3）。

import type { Seat } from "@tetraboard/game-core";

export const SIZE = 15;

export type Cell = Seat | null;

/** 左上から右へ、1 行ずつ並べた 225 マス。 */
export type Board = readonly Cell[];

export interface Square {
  readonly x: number;
  readonly y: number;
}

export const DIRECTIONS: readonly Square[] = [
  { x: 1, y: 0 },
  { x: 0, y: 1 },
  { x: 1, y: 1 },
  { x: 1, y: -1 },
];

export const squareIndex = ({ x, y }: Square): number => y * SIZE + x;

export const isOnBoard = ({ x, y }: Square): boolean =>
  Number.isInteger(x) && Number.isInteger(y) && x >= 0 && x < SIZE && y >= 0 && y < SIZE;

export const cellAt = (board: Board, square: Square): Cell =>
  isOnBoard(square) ? (board[squareIndex(square)] ?? null) : null;

export const emptyBoard = (): Board => Array.from({ length: SIZE * SIZE }, () => null);

export const isFull = (board: Board): boolean => board.every((cell) => cell !== null);

export function countStones(board: Board, seatCount: number): number[] {
  const counts = Array.from({ length: seatCount }, () => 0);
  for (const cell of board) {
    if (cell !== null) counts[cell] = (counts[cell] ?? 0) + 1;
  }
  return counts;
}

export function placeStone(board: Board, seat: Seat, square: Square): Board {
  const next = [...board];
  next[squareIndex(square)] = seat;
  return next;
}

export const step = (square: Square, direction: Square, distance: number): Square => ({
  x: square.x + direction.x * distance,
  y: square.y + direction.y * distance,
});

/** 起点の石の有無を問わず、両側に続く連を負の側から並べる。 */
export function runThrough(
  board: Board,
  square: Square,
  direction: Square,
  owns: (cell: Cell) => boolean,
): Square[] {
  const line: Square[] = [];
  for (const sign of [-1, 1]) {
    if (sign === 1) line.push({ ...square });
    for (let distance = sign; ; distance += sign) {
      const next = step(square, direction, distance);
      if (!isOnBoard(next) || !owns(cellAt(board, next))) break;
      if (sign === -1) line.unshift(next);
      else line.push(next);
    }
  }
  return line;
}

export function winningLines(
  board: Board,
  square: Square,
  owns: (cell: Cell) => boolean,
  exact: boolean,
): Square[][] {
  return DIRECTIONS.map((direction) => runThrough(board, square, direction, owns)).filter((line) =>
    exact ? line.length === 5 : line.length >= 5,
  );
}
