import type { Seat } from "@tetraboard/game-core";
import { legalMovesAt, placeStone, type Board, type Square } from "../board.ts";

export type Position = {
  board: Board;
  turn: Seat | null;
  moves: readonly Square[];
  passed: boolean;
  hash?: number | undefined;
  emptyIndices: readonly number[];
};

export const opponent = (seat: Seat): Seat => 1 - seat;

// 一致を調べる候補を絞るためのハッシュ。キャッシュを読むときは盤も比較する。
const keys = Array.from({ length: 128 }, (_, index) => {
  let value = Math.imul(index + 1, 0x9e3779b1);
  value = Math.imul(value ^ (value >>> 16), 0x85ebca6b);
  return value ^ (value >>> 13);
});

export function boardHash(board: Board): number {
  let hash = 0;
  for (let index = 0; index < board.length; index++) {
    const owner = board[index];
    if (owner != null) hash ^= keys[2 * index + owner]!;
  }
  return hash;
}

export function advance(position: Position, move: Square, trackHash = true): Position {
  const seat = position.turn!;
  const placed = placeStone(position.board, seat, move);
  if (!placed.ok) throw new Error("CPU の合法手を確定できなかった");
  const { board } = placed;
  const next = opponent(seat);
  let hash = trackHash ? position.hash : undefined;
  if (hash !== undefined) {
    hash ^= keys[2 * (move.y * 8 + move.x) + seat]!;
    for (const { x, y } of placed.flipped) {
      const index = 2 * (y * 8 + x);
      hash ^= keys[index]! ^ keys[index + 1]!;
    }
  }
  const { emptyIndices } = position;
  const replies = legalMovesAt(board, next, emptyIndices);
  if (replies.length)
    return { board, turn: next, moves: replies, passed: false, hash, emptyIndices };
  const moves = legalMovesAt(board, seat, emptyIndices);
  return { board, turn: moves.length ? seat : null, moves, passed: true, hash, emptyIndices };
}
