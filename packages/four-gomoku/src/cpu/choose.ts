import type { Seat } from "@tetraboard/game-core";
import type { FourGomokuAction, FourGomokuView } from "../game.ts";
import { resetWork, setWorkLimit, stopCountingWork, workLimitReached } from "../work.ts";
import { evaluate } from "./evaluate.ts";
import { Position, square } from "./position.ts";

export type CpuLevels = readonly [1, 2, 3];
export type CpuLevel = CpuLevels[number];

const all = { rootWidth: Infinity, width: Infinity };
const reply = { rootWidth: 12, width: Infinity, margin: 24, temperature: 7 };
const deep = { margin: 15, temperature: 4 };

// 全レベルで、差と温度はモードごとに持つ。miss は活三などの絞り込みを飛ばす確率（Lv1 だけ 0 でない）。
export const settings = {
  1: {
    singles: { ...all, margin: 490, temperature: 155 },
    doubles: { ...all, margin: 200, temperature: 70 },
    work: Infinity,
    miss: 0.15,
  },
  2: { singles: reply, doubles: reply, work: 500_000, miss: 0 },
  3: {
    singles: { rootWidth: 16, width: 3, ...deep },
    doubles: { rootWidth: 18, width: 8, ...deep },
    work: 12_000_000,
    miss: 0,
  },
} as const;

let progress = { depth: 0, shortcut: null as "forced" | "immediate_win" | null };
export function readSearchProgress() {
  return { ...progress };
}

type Candidate = { index: number; score: number; safe: boolean; stopsFork: boolean };
const byScore = (a: Candidate, b: Candidate) => b.score - a.score;

function search(
  position: Position,
  moves: readonly number[],
  root: Seat,
  level: CpuLevel,
  random: () => number,
) {
  const { sides, doubles } = position;
  const { rootWidth, width, margin } = settings[level][doubles ? "doubles" : "singles"];
  const friendly = (seat: Seat) => sides[seat] === sides[root];
  const value = (seat: Seat) => evaluate(position, seat);
  const rootWins = moves.filter((index) => position.wins(index, root));
  const nextSeat = position.state.order[1]!;
  const forks = moves.filter((index) => position.createsFork(index, nextSeat));
  let candidates = moves
    .map((index) => {
      const before = position.play(index);
      const score = value(root);
      const next = position.state.turn;
      const safe = next === null || friendly(next) || position.winningCounts[sides[next]!] === 0;
      const stopsFork =
        next !== nextSeat ||
        position.winningCounts[sides[root]!]! >= (doubles ? 1 : 2) ||
        !forks.some((point) => position.createsFork(point, nextSeat));
      position.undo(index, before);
      return { index, score, safe, stopsFork };
    })
    .toSorted(byScore);
  progress.depth = 1;
  if (rootWins.length > 0) {
    progress.shortcut = "immediate_win";
    return candidates.filter(({ index }) => rootWins.includes(index));
  }
  // 次席の完成を止められる応手は、根の幅で落とさない。
  if (candidates.some(({ safe }) => safe)) candidates = candidates.filter(({ safe }) => safe);
  // 活三から二つの完成点を作られる手を避ける。こちらが四で応手を迫る場合も読む。
  const stopsFork = candidates.filter((candidate) => candidate.stopsFork);
  if (
    stopsFork.length > 0 &&
    stopsFork.length < candidates.length &&
    (settings[level].miss === 0 || random() >= settings[level].miss)
  )
    candidates = stopsFork;
  if (level === 1) return candidates;

  function maxNReply() {
    const side = position.state.turn;
    if (side === null) return value(root);
    let best = -Infinity;
    let result = -Infinity;
    const replies = position.moves();
    const wins = replies.filter((index) => position.wins(index, side));
    for (const index of wins.length > 0 ? wins : replies) {
      const before = position.play(index);
      const score = value(side);
      if (score > best) {
        best = score;
        result = value(root);
      }
      position.undo(index, before);
    }
    return result;
  }

  function read(depth: number, alpha: number, beta: number): number {
    const side = position.state.turn;
    if (side === null || depth === 0 || (!doubles && position.state.ranks[root]))
      return value(root);
    const maximizing = friendly(side);
    const replies = position.moves();
    const wins = replies.filter((index) => position.wins(index, side));
    const ordered = (wins.length > 0 ? wins : replies)
      .map((index) => {
        const before = position.play(index);
        const score = value(root);
        // シングルスの敵の幅を絞る際は、その敵の評価で候補を並べる。
        const priority = doubles || maximizing ? score : value(side);
        position.undo(index, before);
        return { index, score, priority };
      })
      .toSorted((a, b) =>
        doubles && !maximizing ? a.priority - b.priority : b.priority - a.priority,
      )
      .slice(0, width);
    if (depth === 1) {
      return (maximizing ? Math.max : Math.min)(...ordered.map(({ score }) => score));
    }
    let best = maximizing ? -Infinity : Infinity;
    for (const { index } of ordered) {
      const before = position.play(index);
      const score = read(depth - 1, alpha, beta);
      position.undo(index, before);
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

  const config = settings[level];
  const depthLimit = level === 2 ? 2 : position.state.order.length;
  setWorkLimit(config.work);
  try {
    for (let depth = 2; depth <= depthLimit; depth++) {
      let best = -Infinity;
      const layer = candidates.slice(0, rootWidth).map((candidate) => {
        const before = position.play(candidate.index);
        // 抽選の範囲より低い候補は、上限値だけで落とせる。
        const score = level === 2 ? maxNReply() : read(depth - 1, best - margin - 1, Infinity);
        position.undo(candidate.index, before);
        best = Math.max(best, score);
        return { ...candidate, score };
      });
      candidates = layer.toSorted(byScore);
      progress.depth = depth;
    }
  } catch (error) {
    if (error !== workLimitReached) throw error;
    // 未完の層と、その層で変更した探索用の盤を捨てる。
  }
  return candidates;
}

export function chooseCpuAction(
  view: FourGomokuView,
  seat: Seat,
  level: CpuLevel,
  random: () => number,
): FourGomokuAction | null {
  resetWork();
  progress = { depth: 0, shortcut: null };
  let candidates: Candidate[];
  try {
    if (view.colors === null || view.end !== null || view.turn !== seat) return null;
    const position = new Position({ ...view, colors: view.colors, turn: seat });
    const moves = position.moves();
    if (moves.length === 0) return null;
    if (moves.length === 1) {
      progress.shortcut = "forced";
      return { type: "place", ...square(moves[0]!) };
    }
    candidates = search(position, moves, seat, level, random);
  } finally {
    stopCountingWork();
  }

  const first = candidates[0]!;
  const { margin, temperature } = settings[level][view.mode];
  const weighted = candidates
    .filter(({ score }) => score >= first.score - margin)
    .map(({ index, score }) => ({ index, weight: Math.exp((score - first.score) / temperature) }));
  if (weighted.length === 1) return { type: "place", ...square(first.index) };

  let remaining = random() * weighted.reduce((sum, { weight }) => sum + weight, 0);
  for (const { index, weight } of weighted) {
    remaining -= weight;
    if (remaining <= 0) return { type: "place", ...square(index) };
  }
  return { type: "place", ...square(first.index) };
}
