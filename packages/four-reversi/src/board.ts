// 四人リバーシの盤の計算。規則の本文は docs/rules/four-reversi.md にある。
import type { Seat } from "@tetraboard/game-core";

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

/** 自分以外の石が続き、その先に自分の石がある方向をすべて返す。 */
function capturedBy(board: Board, seat: Seat, square: Square): Square[] {
  const flipped: Square[] = [];
  for (const direction of directions) {
    const line: Square[] = [];
    let x = square.x + direction.x;
    let y = square.y + direction.y;
    while (isOnBoard({ x, y })) {
      const cell = board[index({ x, y })];
      if (cell === null) break;
      if (cell === seat) {
        flipped.push(...line);
        break;
      }
      line.push({ x, y });
      x += direction.x;
      y += direction.y;
    }
  }
  return flipped;
}

type CaptureCheck =
  | { readonly ok: true; readonly flipped: readonly Square[] }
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
  const flipped = capturedBy(board, seat, square);
  if (flipped.length === 0) return { ok: false, reason: "no_capture" };

  const remaining = [...counts];
  for (const stone of flipped) {
    const owner = board[index(stone)]!;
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
  for (const stone of capture.flipped) next[index(stone)] = seat;
  return { ok: true, board: next, flipped: capture.flipped };
}

/** 打てるマスを上の行から、行の中は左から並べる。 */
export function legalMoves(board: Board, seat: Seat, active: readonly Seat[]): Square[] {
  const counts = countStones(board);
  const moves: Square[] = [];
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const square = { x, y };
      if (checkCapture(board, seat, square, active, counts).ok) moves.push(square);
    }
  }
  return moves;
}
