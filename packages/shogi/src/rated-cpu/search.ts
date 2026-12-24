import { MOVE_LIMIT } from "../engine/adjudication.ts";
import type { SearchPosition } from "../cpu/position.ts";
import { values, WIN } from "../cpu/evaluate.ts";
import { setWorkLimit, workLimitReached } from "../work.ts";

/** 手番の側から見た点。 */
export type Evaluator = (position: SearchPosition) => number;

export type SearchConfig = {
  readonly depth: number;
  readonly work: number;
  readonly quiescence: number;
  readonly nullMove: boolean;
  readonly reductions: boolean;
  readonly futility: boolean;
  /** 根の手で、最善からこの点の内にある手の点を正しく求める。 */
  readonly margin: number;
};

type RootScore = { move: number; score: number };

const MATE = WIN - 1000;
const INF = WIN + 1;
const TABLE_BITS = 18;
const TABLE_SIZE = 1 << TABLE_BITS;
const EXACT = 1;
const LOWER = 2;
const UPPER = 3;
const MAX_PLY = 64;

function createSearchTables() {
  return {
    tableKeys: new Int32Array(TABLE_SIZE),
    tableChecks: new Int32Array(TABLE_SIZE),
    tableScores: new Int32Array(TABLE_SIZE),
    tableMoves: new Uint16Array(TABLE_SIZE),
    tableDepths: new Int8Array(TABLE_SIZE),
    tableFlags: new Uint8Array(TABLE_SIZE),
    history: new Int32Array(2 * 128 * 128),
    killers: new Uint16Array(MAX_PLY * 2),
    orderScores: Array.from({ length: MAX_PLY + 16 }, () => new Int32Array(700)),
  };
}

let searchTables: ReturnType<typeof createSearchTables> | undefined;

const origin = (move: number) => (move >> 7) & 127;
const destination = (move: number) => move & 127;
const PROMOTE_MOVE = 1 << 14;

function toTableScore(score: number, ply: number) {
  return score >= MATE ? score + ply : score <= -MATE ? score - ply : score;
}
function fromTableScore(score: number, ply: number) {
  return score >= MATE ? score - ply : score <= -MATE ? score + ply : score;
}

export function searchRoot(
  position: SearchPosition,
  rootMoves: readonly number[],
  config: SearchConfig,
  evaluate: Evaluator,
  moveNumber: number,
  repetitionScores: ReadonlyMap<number, number> = new Map(),
): { scores: RootScore[]; depth: number } {
  // 初回の探索で確保し、呼ぶたびに前の探索の記録を消す。
  const {
    tableKeys,
    tableChecks,
    tableScores,
    tableMoves,
    tableDepths,
    tableFlags,
    history,
    killers,
    orderScores,
  } = (searchTables ??= createSearchTables());
  tableFlags.fill(0);
  history.fill(0);
  killers.fill(0);
  const path = new Int32Array(MAX_PLY + 16);
  const pathChecks = new Int32Array(MAX_PLY + 16);
  // gaveCheck[i]: i 手目（根からの数え）が王手だったか。
  const gaveCheck = new Uint8Array(MAX_PLY + 16);
  path[0] = position.hash;
  pathChecks[0] = position.checkHash;

  function quiescence(alpha: number, beta: number, ply: number, depth: number): number {
    const checked = position.inCheck();
    if (moveNumber + ply >= MOVE_LIMIT && !checked) return 0;
    let best = -INF;
    if (!checked) {
      best = evaluate(position);
      if (best >= beta || depth >= config.quiescence || ply >= MAX_PLY) return best;
      if (best > alpha) alpha = best;
    } else if (ply >= MAX_PLY) {
      return evaluate(position);
    }
    const moves = position.moves(checked ? "all" : "captures");
    if (moves.length === 0) return checked ? -WIN + ply : best;
    const scores = orderScores[ply]!;
    for (let i = 0; i < moves.length; i++) {
      const move = moves[i]!;
      const captured = position.capture(move);
      scores[i] = captured
        ? values[captured & 31]! * 16 - values[position.movingPiece(move) & 31]!
        : move & PROMOTE_MOVE
          ? 1
          : 0;
    }
    for (let i = 0; i < moves.length; i++) {
      pickNext(moves, scores, i);
      const move = moves[i]!;
      if (!checked) {
        // 取っても届かない手は読まない。
        const gain = values[position.capture(move) & 31]! + (move & PROMOTE_MOVE ? 400 : 0);
        if (best + gain + 150 < alpha) continue;
      }
      const captured = position.play(move);
      const score = -quiescence(-beta, -alpha, ply + 1, depth + 1);
      position.undo(move, captured);
      if (score > best) {
        best = score;
        if (score > alpha) {
          alpha = score;
          if (score >= beta) break;
        }
      }
    }
    return best;
  }

  function search(
    depth: number,
    alpha: number,
    beta: number,
    ply: number,
    allowNull: boolean,
  ): number {
    const hash = position.hash;
    const checkHash = position.checkHash;
    // 探索中の反復は引分。片方の連続王手なら、その側の負け。
    for (let i = ply - 2; i >= 0; i -= 2) {
      if (path[i] === hash && pathChecks[i] === checkHash) {
        let theirs = true;
        let ours = true;
        for (let j = ply - 1; j >= i; j -= 2) theirs &&= gaveCheck[j] === 1;
        for (let j = ply - 2; j >= i; j -= 2) ours &&= gaveCheck[j] === 1;
        if (theirs !== ours) return theirs ? WIN - ply : -WIN + ply;
        return 0;
      }
    }
    path[ply] = hash;
    pathChecks[ply] = checkHash;
    const checked = position.inCheck();
    if (moveNumber + ply >= MOVE_LIMIT && !checked) return 0;
    if (depth <= 0) {
      if (!checked) return quiescence(alpha, beta, ply, 0);
      depth = 1;
    }
    if (ply >= MAX_PLY) return evaluate(position);
    const pv = beta - alpha > 1;

    const slot = hash & (TABLE_SIZE - 1);
    let hint = 0;
    if (tableFlags[slot] && tableKeys[slot] === hash && tableChecks[slot] === checkHash) {
      hint = tableMoves[slot]!;
      if (!pv && tableDepths[slot]! >= depth) {
        const score = fromTableScore(tableScores[slot]!, ply);
        const flag = tableFlags[slot];
        if (flag === EXACT || (flag === LOWER ? score >= beta : score <= alpha)) return score;
      }
    }

    const stand = checked ? -INF : evaluate(position);
    if (!pv && !checked && Math.abs(beta) < MATE) {
      if (config.futility && depth <= 3 && stand - 150 * depth >= beta) return stand;
      if (config.nullMove && allowNull && depth >= 3 && stand >= beta) {
        position.pass();
        const reduction = depth >= 7 ? 4 : 3;
        const score = -search(depth - reduction, -beta, -beta + 1, ply + 1, false);
        position.pass();
        if (score >= beta) return score >= MATE ? beta : score;
      }
    }

    const moves = position.moves("all");
    if (moves.length === 0) return -WIN + ply;
    const scores = orderScores[ply]!;
    const side = position.turn;
    for (let i = 0; i < moves.length; i++) {
      const move = moves[i]!;
      if (move === hint) {
        scores[i] = 1 << 30;
        continue;
      }
      const captured = position.capture(move);
      if (captured) {
        scores[i] =
          (1 << 26) + values[captured & 31]! * 16 - values[position.movingPiece(move) & 31]!;
      } else if (move === killers[ply * 2]) {
        scores[i] = (1 << 25) + 1;
      } else if (move === killers[ply * 2 + 1]) {
        scores[i] = 1 << 25;
      } else {
        scores[i] =
          history[(side * 128 + origin(move)) * 128 + destination(move)]! +
          (move & PROMOTE_MOVE ? 1 << 20 : 0);
      }
    }

    const originalAlpha = alpha;
    let best = -INF;
    let bestMove = 0;
    for (let i = 0; i < moves.length; i++) {
      pickNext(moves, scores, i);
      const move = moves[i]!;
      const captured = position.play(move);
      const givesCheck = position.inCheck();
      gaveCheck[ply] = givesCheck ? 1 : 0;
      const quiet = !captured && !(move & PROMOTE_MOVE) && !givesCheck;
      if (
        config.futility &&
        quiet &&
        !checked &&
        !pv &&
        i > 0 &&
        depth <= 2 &&
        best > -MATE &&
        stand + 200 * depth <= alpha
      ) {
        position.undo(move, captured);
        continue;
      }
      let score: number;
      if (i === 0) {
        score = -search(depth - 1, -beta, -alpha, ply + 1, true);
      } else {
        let reduction = 0;
        if (config.reductions && quiet && !checked && depth >= 3 && i >= 3) {
          reduction = i >= 8 && depth >= 5 ? 2 : 1;
          if (pv) reduction = Math.max(0, reduction - 1);
        }
        score = -search(depth - 1 - reduction, -alpha - 1, -alpha, ply + 1, true);
        if (score > alpha && reduction > 0) {
          score = -search(depth - 1, -alpha - 1, -alpha, ply + 1, true);
        }
        if (score > alpha && score < beta) {
          score = -search(depth - 1, -beta, -alpha, ply + 1, true);
        }
      }
      position.undo(move, captured);
      if (score > best) {
        best = score;
        bestMove = move;
        if (score > alpha) {
          alpha = score;
          if (score >= beta) {
            if (!captured) {
              if (killers[ply * 2] !== move) {
                killers[ply * 2 + 1] = killers[ply * 2]!;
                killers[ply * 2] = move;
              }
              const index = (side * 128 + origin(move)) * 128 + destination(move);
              history[index] = Math.min(history[index]! + depth * depth, 1 << 19);
            }
            break;
          }
        }
      }
    }
    if (best === -INF) best = alpha;
    tableKeys[slot] = hash;
    tableChecks[slot] = checkHash;
    tableScores[slot] = toTableScore(best, ply);
    tableMoves[slot] = bestMove;
    tableDepths[slot] = depth;
    tableFlags[slot] = best >= beta ? LOWER : best > originalAlpha ? EXACT : UPPER;
    return best;
  }

  // 根: 最善から margin の内にある手は、点を正しく求める。
  let current: RootScore[] = rootMoves.map((move) => ({ move, score: 0 }));
  let completed = 0;
  try {
    for (let depth = 1; depth <= config.depth; depth++) {
      // 1 段目は仕事の上限の外で読み切る。読み切れないと、点のない手から選ぶことになる。
      setWorkLimit(depth === 1 ? Infinity : config.work);
      const next: RootScore[] = [];
      let best = -INF;
      for (const { move } of current) {
        const known = repetitionScores.get(move);
        if (known !== undefined) {
          next.push({ move, score: known });
          if (known > best) best = known;
          continue;
        }
        const captured = position.play(move);
        gaveCheck[0] = position.inCheck() ? 1 : 0;
        let score: number;
        const floor = best === -INF ? -INF : best - config.margin - 1;
        if (best === -INF) {
          score = -search(depth - 1, -INF, INF, 1, true);
        } else {
          score = -search(depth - 1, -(floor + 1), -floor, 1, true);
          if (score > floor) score = -search(depth - 1, -INF, -floor, 1, true);
        }
        position.undo(move, captured);
        if (score > best) best = score;
        next.push({ move, score });
      }
      current = next.toSorted((a, b) => b.score - a.score);
      completed = depth;
      if (Math.abs(best) >= MATE) break;
    }
  } catch (error) {
    if (error !== workLimitReached) throw error;
  }
  return { scores: current, depth: completed };
}

function pickNext(moves: number[], scores: Int32Array, from: number) {
  let best = from;
  for (let i = from + 1; i < moves.length; i++) if (scores[i]! > scores[best]!) best = i;
  if (best !== from) {
    const move = moves[from]!;
    moves[from] = moves[best]!;
    moves[best] = move;
    const score = scores[from]!;
    scores[from] = scores[best]!;
    scores[best] = score;
  }
}
