// リバーシの CPU。旧版と同じ手を選ぶように移している（docs/rules/reversi.md の「CPU」）。
//
// - レベル 1: 打てるマスから一様に選ぶ。
// - レベル 2: 自分の手と相手の応手まで読み、盤を点数にして選ぶ。

import type { Seat } from "@tetraboard/game-core";
import {
  SIZE,
  cellAt,
  countStones,
  findNextTurn,
  legalMoves,
  placeStone,
  type Board,
  type Square,
} from "./board.ts";

export type CpuLevel = 1 | 2;

const SEAT_COUNT = 2;

/** 打ったあとの盤と、次に打つ席。終局なら next は null。 */
interface Position {
  readonly board: Board;
  readonly next: Seat | null;
}

function play(board: Board, seat: Seat, square: Square): Position | null {
  const placed = placeStone(board, seat, square);
  if (!placed.ok) return null;
  return { board: placed.board, next: findNextTurn(placed.board, seat, SEAT_COUNT).next };
}

/**
 * 席ごとの点数。大きいほどその席に良い。
 * - 終局なら、勝ち 40,000・引分 20,000・負け 0 に石の数を足す。
 * - 途中なら、石 1 点、角 25 点、角以外の辺 5 点、打てるマス 1 つにつき 3 点。
 */
function evaluate({ board, next }: Position): number[] {
  const stones = countStones(board, SEAT_COUNT);
  if (next === null) {
    const best = Math.max(...stones);
    const isDraw = stones.every((count) => count === best);
    return stones.map((count) => (isDraw ? 20_000 : count === best ? 40_000 : 0) + count);
  }
  return stones.map((count, seat) => {
    let corners = 0;
    let edges = 0;
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        if (cellAt(board, { x, y }) !== seat) continue;
        const onSideX = x === 0 || x === SIZE - 1;
        const onSideY = y === 0 || y === SIZE - 1;
        if (onSideX && onSideY) corners++;
        else if (onSideX || onSideY) edges++;
      }
    }
    return count + 25 * corners + 5 * edges + 3 * legalMoves(board, seat).length;
  });
}

/**
 * seat の手を選ぶ。打てるマスがなければ null。
 * random は 0 以上 1 未満を返す関数で、レベル 1 だけが使う。
 */
export function chooseMove(
  board: Board,
  seat: Seat,
  level: CpuLevel,
  random: () => number,
): Square | null {
  const moves = legalMoves(board, seat);
  if (moves.length === 0) return null;
  if (level === 1) {
    return moves[Math.min(moves.length - 1, Math.floor(random() * moves.length))] ?? null;
  }

  // レベル 2: 各手について、次の席がいちばん得をする応手を相手が選ぶと考え、
  // そのときの自分の点数で比べる。次の席が自分（相手が自動パス）なら、自分の 2 手目を読む。
  // 点数が同じなら、先に見た手（上の行、行の中は左）を選ぶ。
  let best: Square | null = null;
  let bestScore = -Infinity;
  for (const move of moves) {
    const first = play(board, seat, move);
    if (first === null) continue;
    let score = evaluate(first)[seat] ?? 0;
    if (first.next !== null) {
      const replier = first.next;
      let replyScore = -Infinity;
      for (const reply of legalMoves(first.board, replier)) {
        const second = play(first.board, replier, reply);
        if (second === null) continue;
        const values = evaluate(second);
        const value = values[replier] ?? 0;
        if (value > replyScore) {
          replyScore = value;
          score = values[seat] ?? 0;
        }
      }
    }
    if (score > bestScore) {
      bestScore = score;
      best = move;
    }
  }
  return best;
}
