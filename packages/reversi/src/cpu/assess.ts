import type { Seat } from "@tetraboard/game-core";
import { countStones, legalMovesAt, type Board } from "../board.ts";
import type { ReversiState } from "../game.ts";
import { resetWork, setWorkLimit, stopCountingWork, workLimitReached } from "../work.ts";
import { evaluate } from "./evaluate.ts";
import { advance, opponent, type Position } from "./position.ts";

/** 計算の方法を変えたら上げる。画面の保存の鍵に使う。 */
export const ADVANTAGE_VERSION: number = 1;
/** 黒から見た石の差は -64〜64。 */
export const ADVANTAGE_RANGE = 64;

export interface Advantage {
  /** 黒（先手）から見た終局の石の差の見込み。 */
  score: number;
  /** 終局まで読み切った値なら true。 */
  exact: boolean;
}

const endgameEmpty = 14;
const endgameWork = 1_500_000;
const midgameWork = 500_000;
const shallowWork = midgameWork + 40_000;
const scale = 800;

const corner = (i: number) => Number(i === 0 || i === 7 || i === 56 || i === 63);

function replies(child: Position, mover: Seat): number {
  return child.turn === mover ? -child.moves.length : child.moves.length;
}

function stoneDifference(board: Board, black: Seat): number {
  const stones = countStones(board, 2);
  return stones[black]! - stones[opponent(black)]!;
}

function search(
  position: Position,
  black: Seat,
  remaining: number,
  depth: number,
  alpha: number,
  beta: number,
  exact: boolean,
): number {
  const side = position.turn;
  if (side === null) return stoneDifference(position.board, black);
  if (depth === 0) return ADVANTAGE_RANGE * Math.tanh(evaluate(position, black, remaining) / scale);

  // 終盤は相手の応手が少ない順に読む。同じ側が続けて打てる手も先に読む。
  const children =
    exact && remaining >= 7
      ? position.moves
          .map((move) => advance(position, move, false))
          .toSorted((a, b) => replies(a, side) - replies(b, side))
      : undefined;
  const maximizing = side === black;
  let best = maximizing ? -Infinity : Infinity;
  for (let i = 0; i < position.moves.length; i++) {
    const child = children?.[i] ?? advance(position, position.moves[i]!, false);
    const score = search(child, black, remaining - 1, depth - 1, alpha, beta, exact);
    if (maximizing) {
      best = Math.max(best, score);
      alpha = Math.max(alpha, best);
    } else {
      best = Math.min(best, score);
      beta = Math.min(beta, best);
    }
    if (alpha >= beta) break;
  }
  return best;
}

/** 棋譜の 1 局面を採点する。開始前や石の数で勝敗が決まらない終局は null。 */
export function assessReversi(state: ReversiState): Advantage | null {
  const { board, black, end } = state;
  if (black === null || end?.reason === "last_player") return null;
  if (end !== null) return { score: stoneDifference(board, black), exact: true };
  let turn = state.turn;
  if (turn === null) return null;

  const emptyIndices: number[] = [];
  for (let i = 0; i < board.length; i++) {
    if (board[i] === null) emptyIndices.push(i);
  }
  // 同じ優先度の手は盤の順で読む。角を先に試す。
  emptyIndices.sort((a, b) => corner(b) - corner(a));
  const empty = emptyIndices.length;

  resetWork();
  try {
    let moves = legalMovesAt(board, turn, emptyIndices);
    const passed = moves.length === 0;
    if (passed) {
      turn = opponent(turn);
      moves = legalMovesAt(board, turn, emptyIndices);
      // 再生では、最後の自動パスが記録される前の状態も渡せる。
      if (moves.length === 0) return { score: stoneDifference(board, black), exact: true };
    }
    const position = { board, turn, moves, passed, emptyIndices };

    const attempt = (depth: number, limit: number, exact: boolean): number | undefined => {
      setWorkLimit(limit);
      try {
        return search(position, black, empty, depth, -Infinity, Infinity, exact);
      } catch (error) {
        if (error !== workLimitReached) throw error;
      }
    };

    if (empty <= endgameEmpty) {
      const score = attempt(empty, endgameWork, true);
      if (score !== undefined) return { score, exact: true };
      resetWork();
    }
    // 偶数の深さにそろえ、自動パスがなければ評価する葉の手番をそろえる。
    let score = attempt(4, midgameWork, false) ?? attempt(2, shallowWork, false);
    if (score === undefined) {
      // 盤を一度見る分を確保する（合法手の検査は最大 64 マス）。
      setWorkLimit(shallowWork + board.length + 5);
      score = search(position, black, empty, 0, -Infinity, Infinity, false);
    }
    return { score: score === 0 ? 0 : score, exact: false };
  } finally {
    stopCountingWork();
  }
}
