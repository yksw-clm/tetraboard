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
  /** 終局まで読み切った値として表示できるなら true。 */
  exact: boolean;
}

const endgameEmpty = 15;
const probeEmpty = 18;
const deepEmpty = 26;
const endgameWork = 6_500_000;
const probeWork = 4_300_000;
const deepWork = 700_000;
const midgameWork = deepWork + 350_000;
const shallowWork = midgameWork + 40_000;
const scale = 800;
const tableCapacity = 32_768;

type BoundsTable = Map<string, { lower: number; upper: number }>;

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
  table?: BoundsTable,
): number {
  const side = position.turn;
  if (side === null) return stoneDifference(position.board, black);
  if (depth === 0) return ADVANTAGE_RANGE * Math.tanh(evaluate(position, black, remaining) / scale);

  // 盤と手番をそのまま鍵にし、別の局面の範囲を使わない。
  const key = table && remaining >= 6 ? `${side}:${position.board.join(",")}` : undefined;
  const cached = key === undefined ? undefined : table?.get(key);
  if (cached) {
    if (cached.lower === cached.upper || cached.lower >= beta) return cached.lower;
    if (cached.upper <= alpha) return cached.upper;
  }
  const originalAlpha = alpha;
  // 終盤は相手の応手が少ない順に読む。同じ側が続けて打てる手も先に読む。
  const children =
    (table && remaining >= 7) || depth >= 4
      ? position.moves
          .map((move) => advance(position, move, false))
          .toSorted((a, b) => replies(a, side) - replies(b, side))
      : undefined;
  const maximizing = side === black;
  let best = maximizing ? -Infinity : Infinity;
  for (let i = 0; i < position.moves.length; i++) {
    const child = children?.[i] ?? advance(position, position.moves[i]!, false);
    const score = search(child, black, remaining - 1, depth - 1, alpha, beta, table);
    if (maximizing) {
      best = Math.max(best, score);
      alpha = Math.max(alpha, best);
    } else {
      best = Math.min(best, score);
      beta = Math.min(beta, best);
    }
    if (alpha >= beta) break;
  }
  if (key !== undefined && table && table.size < tableCapacity) {
    table.set(key, {
      lower: best <= originalAlpha ? (cached?.lower ?? -ADVANTAGE_RANGE) : best,
      upper: best >= beta ? (cached?.upper ?? ADVANTAGE_RANGE) : best,
    });
  }
  return best;
}

function refine(
  position: Position & { turn: Seat },
  black: Seat,
  empty: number,
  estimate: number,
): Advantage {
  resetWork();
  setWorkLimit(empty <= endgameEmpty ? endgameWork : probeWork);
  const table: BoundsTable = new Map();
  const { turn } = position;
  const sign = turn === black ? 1 : -1;
  const guess = estimate * sign;
  let low = -ADVANTAGE_RANGE;
  let high = ADVANTAGE_RANGE;
  let pivot = Math.floor(guess);
  try {
    // 終局まで読み、境目のどちら側かを確かめながら石の差の範囲を狭める。
    while (low < high) {
      pivot = Math.min(pivot, high - 1);
      const bound = search(position, turn, empty, empty, pivot, pivot + 1, table);
      if (bound <= pivot) high = Math.min(high, bound);
      else low = Math.max(low, bound);
      pivot = Math.floor((low + high) / 2);
    }
  } catch (error) {
    if (error !== workLimitReached) throw error;
  }
  // 途中で止まっても、確かめた範囲は見込みに使える。
  const score = Math.max(low, Math.min(high, guess)) * sign;
  return { score: score === 0 ? 0 : score, exact: low === high && empty <= endgameEmpty };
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

    const attempt = (depth: number, limit: number): number | undefined => {
      setWorkLimit(limit);
      try {
        return search(position, black, empty, depth, -Infinity, Infinity);
      } catch (error) {
        if (error !== workLimitReached) throw error;
      }
    };

    // 偶数の深さにそろえ、自動パスがなければ評価する葉の手番をそろえる。
    let score =
      (empty <= deepEmpty ? attempt(6, deepWork) : undefined) ??
      attempt(4, midgameWork) ??
      attempt(2, shallowWork);
    if (score === undefined) {
      setWorkLimit(shallowWork + board.length + 5);
      score = search(position, black, empty, 0, -Infinity, Infinity);
    }
    if (empty <= probeEmpty) return refine(position, black, empty, score);
    return { score: score === 0 ? 0 : score, exact: false };
  } finally {
    stopCountingWork();
  }
}

/** 計算を途中から始めても、読み切りの印は棋譜の末尾で連続する範囲だけに付ける。 */
export function* assessReversiSequence(
  states: readonly ReversiState[],
  from: number,
): Generator<Advantage | null> {
  const tail: (Advantage | null)[] = [];
  let lastEstimate = -1;
  for (let i = from; i < states.length; i++) {
    const point = assessReversi(states[i]!);
    if (tail.length === 0 && !point?.exact) {
      yield point;
      continue;
    }
    if (point && !point.exact) lastEstimate = tail.length;
    tail.push(point);
  }
  for (const [index, point] of tail.entries()) {
    yield point?.exact && index < lastEstimate ? { ...point, exact: false } : point;
  }
}
