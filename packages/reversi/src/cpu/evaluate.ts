import type { Seat } from "@tetraboard/game-core";
import { legalMovesAt, neighbors } from "../board.ts";
import { addWork } from "../work.ts";
import { opponent, type Position } from "./position.ts";

const corners = [
  [0, 1, 8],
  [7, -1, 8],
  [56, 1, -8],
  [63, -1, -8],
] as const;

export const WIN = 100_000;

export function evaluate(position: Position, root: Seat, empty: number): number {
  addWork(5);
  const { board, turn, moves, passed } = position;
  let stones = 0;
  let frontier = 0;
  for (let index = 0; index < board.length; index++) {
    const owner = board[index];
    if (owner === null) continue;
    const sign = owner === root ? 1 : -1;
    stones += sign;
    if (turn !== null) {
      for (const neighbor of neighbors[index]!) {
        if (board[neighbor] !== null) continue;
        frontier += sign;
        break;
      }
    }
  }
  if (turn === null) return Math.sign(stones) * WIN + stones * 10;

  const stoneWeight = empty >= 40 ? -2 : empty >= 16 ? 0 : 4;
  const otherMoves = passed ? 0 : legalMovesAt(board, opponent(turn), position.emptyIndices).length;
  const mobility = (turn === root ? 1 : -1) * (moves.length - otherMoves);
  let score = stones * stoneWeight + mobility * 12 - frontier * 5;
  const signAt = (index: number) => (board[index] === null ? 0 : board[index] === root ? 1 : -1);
  for (const [corner, horizontal, vertical] of corners) {
    const sign = signAt(corner);
    if (sign === 0) {
      score -= 30 * signAt(corner + horizontal + vertical);
      score -= 12 * (signAt(corner + horizontal) + signAt(corner + vertical));
      continue;
    }
    score += sign * 80;
    // 両端から数える。反対側の角は、その角の点に含める。
    for (const direction of [horizontal, vertical]) {
      for (let step = 1; step < 7 && signAt(corner + step * direction) === sign; step++) {
        score += sign * 15;
      }
    }
  }
  return score;
}
