// 四人リバーシの盤の計算。規則の本文は docs/rules/four-reversi.md にある。
import type { Seat } from "@tetraboard/game-core";
import { addWork } from "./work.ts";

export const SIZE = 8;

/** 石がなければ null、あれば持ち主の席。 */
export type Cell = Seat | null;

/** 左上から 1 行ずつ並べた 64 マス。マス (x, y) は board[y * 8 + x]。 */
export type Board = readonly Cell[];

export interface Square {
  readonly x: number;
  readonly y: number;
}

export type PlaceError = "out_of_bounds" | "occupied" | "no_capture" | "eliminates_player";

const directions = [-1, 0, 1].flatMap((y) =>
  [-1, 0, 1].filter((x) => x !== 0 || y !== 0).map((x) => ({ x, y })),
);
const index = ({ x, y }: Square) => y * SIZE + x;
const isOnBoard = ({ x, y }: Square): boolean =>
  Number.isInteger(x) && Number.isInteger(y) && x >= 0 && x < SIZE && y >= 0 && y < SIZE;

export const emptyBoard = (): Board => Array.from({ length: SIZE * SIZE }, () => null);
export const isFull = (board: Board): boolean => board.every((cell) => cell !== null);

/** 始まりの盤。黒・白・赤・青の順に席を受け取る。 */
export function initialBoard(black: Seat, white: Seat, red: Seat, blue: Seat): Board {
  const board = [...emptyBoard()];
  for (const [seat, x, y] of [
    [black, 3, 2],
    [black, 4, 3],
    [white, 3, 4],
    [white, 4, 5],
    [red, 3, 3],
    [red, 2, 4],
    [blue, 5, 3],
    [blue, 4, 4],
  ] as const) {
    board[index({ x, y })] = seat;
  }
  return board;
}

/** 席ごとの石の数。 */
export function countStones(board: Board): number[] {
  const counts = [0, 0, 0, 0];
  for (const cell of board) {
    if (cell !== null) counts[cell] = counts[cell]! + 1;
  }
  return counts;
}

const squares = Array.from({ length: SIZE * SIZE }, (_, cell) => ({
  x: cell % SIZE,
  y: Math.floor(cell / SIZE),
}));

const rays = squares.map((square) =>
  directions.map((direction) => {
    const ray: number[] = [];
    let x = square.x + direction.x;
    let y = square.y + direction.y;
    while (x >= 0 && x < SIZE && y >= 0 && y < SIZE) {
      ray.push(y * SIZE + x);
      x += direction.x;
      y += direction.y;
    }
    return ray;
  }),
);

export const neighbors = rays.map((lines) => lines.flatMap((line) => line.slice(0, 1)));

type CaptureCheck =
  | { readonly ok: true; readonly flipped: readonly number[] }
  | { readonly ok: false; readonly reason: PlaceError };

function checkCapture(
  board: Board,
  seat: Seat,
  square: Square,
  active: readonly Seat[],
  counts: readonly number[],
): CaptureCheck {
  if (!isOnBoard(square)) return { ok: false, reason: "out_of_bounds" };
  if (board[index(square)] !== null) return { ok: false, reason: "occupied" };
  addWork(1);
  const flipped: number[] = [];
  for (const ray of rays[index(square)]!) {
    for (const [offset, cellIndex] of ray.entries()) {
      const cell = board[cellIndex];
      if (cell === null) break;
      if (cell === seat) {
        for (let i = 0; i < offset; i++) flipped.push(ray[i]!);
        break;
      }
    }
  }
  if (flipped.length === 0) return { ok: false, reason: "no_capture" };

  const remaining = [...counts];
  for (const stone of flipped) {
    const owner = board[stone]!;
    remaining[owner] = remaining[owner]! - 1;
  }
  if (active.some((other) => other !== seat && remaining[other] === 0)) {
    return { ok: false, reason: "eliminates_player" };
  }
  return { ok: true, flipped };
}

export function placeStone(
  board: Board,
  seat: Seat,
  square: Square,
  active: readonly Seat[],
):
  | { readonly ok: true; readonly board: Board; readonly flipped: readonly Square[] }
  | { readonly ok: false; readonly reason: PlaceError } {
  const capture = checkCapture(board, seat, square, active, countStones(board));
  if (!capture.ok) return capture;
  const next = [...board];
  next[index(square)] = seat;
  for (const stone of capture.flipped) next[stone] = seat;
  return {
    ok: true,
    board: next,
    flipped: capture.flipped.map((stone) => ({ ...squares[stone]! })),
  };
}

/** 打てるマスを上の行から、行の中は左から並べる。 */
export function legalMoves(board: Board, seat: Seat, active: readonly Seat[]): Square[] {
  const counts = countStones(board);
  const moves: Square[] = [];
  for (const square of squares) {
    if (checkCapture(board, seat, square, active, counts).ok) moves.push({ ...square });
  }
  return moves;
}
