import type { Seat } from "@tetraboard/game-core";
import { legalMovesAt, placeStone, type Board, type Square } from "../board.ts";

export type Position = {
  board: Board;
  turn: Seat | null;
  moves: readonly Square[];
  passed: boolean;
  hash?: number | undefined;
  checkHash?: number | undefined;
  emptyIndices: readonly number[];
};

export const opponent = (seat: Seat): Seat => 1 - seat;

// 各マスと色に、照合用の 32 ビット値を 2 つ割り当てる。
const keys = Uint32Array.from({ length: 256 }, (_, index) => {
  let value = Math.imul(index + 1, 0x9e3779b1);
  value = Math.imul(value ^ (value >>> 16), 0x85ebca6b);
  value = Math.imul(value ^ (value >>> 13), 0xc2b2ae35);
  return value ^ (value >>> 16);
});

export function boardHashes(board: Board): { hash: number; checkHash: number } {
  let hash = 0;
  let checkHash = 0;
  for (let index = 0; index < board.length; index++) {
    const owner = board[index];
    if (owner != null) {
      const key = 2 * index + owner;
      hash ^= keys[key]!;
      checkHash ^= keys[key + 128]!;
    }
  }
  return { hash, checkHash };
}

export function advance(position: Position, move: Square, trackHash = true): Position {
  const seat = position.turn!;
  const placed = placeStone(position.board, seat, move);
  if (!placed.ok) throw new Error("CPU の合法手を確定できなかった");
  const { board } = placed;
  const next = opponent(seat);
  let hash = trackHash ? position.hash : undefined;
  let checkHash = trackHash ? position.checkHash : undefined;
  if (hash !== undefined && checkHash !== undefined) {
    const key = 2 * (move.y * 8 + move.x) + seat;
    hash ^= keys[key]!;
    checkHash ^= keys[key + 128]!;
    for (const { x, y } of placed.flipped) {
      const index = 2 * (y * 8 + x);
      hash ^= keys[index]! ^ keys[index + 1]!;
      checkHash ^= keys[index + 128]! ^ keys[index + 129]!;
    }
  }
  const { emptyIndices } = position;
  const replies = legalMovesAt(board, next, emptyIndices);
  if (replies.length)
    return { board, turn: next, moves: replies, passed: false, hash, checkHash, emptyIndices };
  const moves = legalMovesAt(board, seat, emptyIndices);
  return {
    board,
    turn: moves.length ? seat : null,
    moves,
    passed: true,
    hash,
    checkHash,
    emptyIndices,
  };
}
