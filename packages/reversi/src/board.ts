// リバーシの盤の計算。規則の本文は docs/rules/reversi.md にある。
//
// ここには、盤と席だけで決まる計算を置く。手番、時計、終局の記録は game.ts が持つ。
// CPU も同じ関数で先を読む。

import type { Seat } from "@tetraboard/game-core";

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

/**
 * seat が square に置いたときに返る石。8 方向それぞれで、相手の石が続いたあとに
 * 自分の石があれば、その間の石を返す。空きマスか盤の端で止まった方向は返さない。
 */
function capturedBy(board: Board, seat: Seat, square: Square): Square[] {
  const captured: Square[] = [];
  for (const direction of DIRECTIONS) {
    const line: Square[] = [];
    let current = { x: square.x + direction.x, y: square.y + direction.y };
    while (isOnBoard(current)) {
      const cell = cellAt(board, current);
      if (cell === null) break;
      if (cell === seat) {
        captured.push(...line);
        break;
      }
      line.push(current);
      current = { x: current.x + direction.x, y: current.y + direction.y };
    }
  }
  return captured;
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
  const flipped = capturedBy(board, seat, square);
  if (flipped.length === 0) return { ok: false, reason: "no_capture" };

  const next = [...board];
  next[index(square)] = seat;
  for (const stone of flipped) next[index(stone)] = seat;
  return { ok: true, board: next, flipped };
}

/** seat が打てるマス。上の行から、行の中は左から並べる（CPU の同点の扱いがこの順に頼る）。 */
export function legalMoves(board: Board, seat: Seat): Square[] {
  const moves: Square[] = [];
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const square = { x, y };
      if (cellAt(board, square) === null && capturedBy(board, seat, square).length > 0) {
        moves.push(square);
      }
    }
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
