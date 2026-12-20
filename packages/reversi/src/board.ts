// リバーシの盤の計算。規則の本文は docs/rules/reversi.md にある。
//
// ここには、盤と席だけで決まる計算を置く。手番、時計、終局の記録は game.ts が持つ。
// CPU も同じ関数で先を読む。

import type { Seat } from "@tetraboard/game-core";

import { addWork } from "./work.ts";

export const SIZE = 8;

/** マス。石がなければ null、あればその石の持ち主の席。 */
export type Cell = Seat | null;

/** 盤。左上から右へ、1 行ずつ並べた 64 マス。マス (x, y) は board[y * 8 + x]。 */
export type Board = readonly Cell[];

/** マスの位置。左上の A1 が (0, 0)、右下の H8 が (7, 7)。 */
export interface Square {
  readonly x: number;
  readonly y: number;
}

export type PlaceError = "out_of_bounds" | "occupied" | "no_capture";

const DIRECTIONS: readonly Square[] = [-1, 0, 1].flatMap((y) =>
  [-1, 0, 1].filter((x) => x !== 0 || y !== 0).map((x) => ({ x, y })),
);

const index = ({ x, y }: Square) => y * SIZE + x;

export const isOnBoard = ({ x, y }: Square): boolean =>
  Number.isInteger(x) && Number.isInteger(y) && x >= 0 && x < SIZE && y >= 0 && y < SIZE;

export const cellAt = (board: Board, square: Square): Cell => board[index(square)] ?? null;

/** 石のない盤。 */
export const emptyBoard = (): Board => Array.from({ length: SIZE * SIZE }, () => null);

/** 始まりの盤。黒は E4・D5、白は D4・E5 に置く。 */
export function initialBoard(black: Seat, white: Seat): Board {
  const board = [...emptyBoard()];
  board[index({ x: 4, y: 3 })] = black;
  board[index({ x: 3, y: 4 })] = black;
  board[index({ x: 3, y: 3 })] = white;
  board[index({ x: 4, y: 4 })] = white;
  return board;
}

const squares = Array.from({ length: SIZE * SIZE }, (_, i) => ({
  x: i % SIZE,
  y: Math.floor(i / SIZE),
}));
const rays = squares.map(({ x, y }) =>
  DIRECTIONS.map(({ x: dx, y: dy }) => {
    const ray: number[] = [];
    for (let step = 1; isOnBoard({ x: x + step * dx, y: y + step * dy }); step++) {
      ray.push((y + step * dy) * SIZE + x + step * dx);
    }
    return ray;
  }),
);
export const neighbors = rays.map((lines) => lines.flatMap((ray) => ray.slice(0, 1)));
const captureRays = rays.map((lines) => lines.filter((ray) => ray.length >= 2));
const allIndices = squares.map((_, i) => i);

/** 返せる石を探す。合法手の検査だけなら、最初の方向で止める。 */
function captures(board: Board, seat: Seat, target: number, flipped?: Square[]): boolean {
  addWork(1);
  let found = false;
  for (const ray of captureRays[target]!) {
    const first = board[ray[0]!];
    if (first == null || first === seat) continue;
    for (let step = 1; step < ray.length; step++) {
      const cell = board[ray[step]!];
      if (cell == null) break;
      if (cell !== seat) continue;
      if (!flipped) return true;
      found = true;
      for (let i = 0; i < step; i++) flipped.push({ ...squares[ray[i]!]! });
      break;
    }
  }
  return found;
}

/** seat が square に石を置く。1 枚も返せない手は打てない。 */
export function placeStone(
  board: Board,
  seat: Seat,
  square: Square,
):
  | { readonly ok: true; readonly board: Board; readonly flipped: readonly Square[] }
  | { readonly ok: false; readonly reason: PlaceError } {
  if (!isOnBoard(square)) return { ok: false, reason: "out_of_bounds" };
  if (cellAt(board, square) !== null) return { ok: false, reason: "occupied" };
  const flipped: Square[] = [];
  if (!captures(board, seat, index(square), flipped)) return { ok: false, reason: "no_capture" };

  addWork(5);
  const next = [...board];
  next[index(square)] = seat;
  for (const stone of flipped) next[index(stone)] = seat;
  return { ok: true, board: next, flipped };
}

/** seat が打てるマス。上の行から、行の中は左から並べる。 */
export function legalMoves(board: Board, seat: Seat): Square[] {
  return legalMovesAt(board, seat, allIndices);
}

/** 探索の根で埋まっていたマスは、その先でも空かない。 */
export function legalMovesAt(board: Board, seat: Seat, indices: readonly number[]): Square[] {
  const moves: Square[] = [];
  for (const i of indices) {
    if (board[i] == null && captures(board, seat, i)) moves.push({ ...squares[i]! });
  }
  return moves;
}

export const isFull = (board: Board): boolean => board.every((cell) => cell !== null);

/** 席ごとの石の数。 */
export function countStones(board: Board, seatCount: number): number[] {
  const counts = Array.from({ length: seatCount }, () => 0);
  for (const cell of board) {
    if (cell !== null) counts[cell] = (counts[cell] ?? 0) + 1;
  }
  return counts;
}

/**
 * mover が打ったあと、次に打つ席を探す。mover の次の席から順に見て、打てない席は自動パスする。
 * 盤が埋まったか、mover まで一周して全員が打てなければ、next は null（終局）。
 */
export function findNextTurn(
  board: Board,
  mover: Seat,
  seatCount: number,
): { readonly passed: readonly Seat[]; readonly next: Seat | null } {
  if (isFull(board)) return { passed: [], next: null };
  const passed: Seat[] = [];
  for (let step = 1; step <= seatCount; step++) {
    const seat = (mover + step) % seatCount;
    if (legalMoves(board, seat).length > 0) return { passed, next: seat };
    passed.push(seat);
  }
  return { passed, next: null };
}
