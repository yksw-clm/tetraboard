import type { Seat } from "@tetraboard/game-core";
import type { GomokuAction, GomokuView } from "../game.ts";
import { resetWork, setWorkLimit, stopCountingWork, workLimitReached } from "../work.ts";
import { evaluate, WIN } from "./evaluate.ts";
import { Position, squares } from "./position.ts";

export type CpuLevels = readonly [1, 2, 3];
export type CpuLevel = CpuLevels[number];

export const settings = {
  1: { depth: 1, rootWidth: Infinity, work: Infinity, margin: 170, temperature: 50, miss: 0.2 },
  2: { depth: 4, rootWidth: 12, width: 4, work: 1_000_000, margin: 24, temperature: 7 },
  3: { depth: 6, rootWidth: 24, width: 10, work: 9_000_000, margin: 15, temperature: 4 },
} as const;

type SearchProgress = { depth: number; shortcut: "forced" | "immediate_win" | null };
let progress: SearchProgress = { depth: 0, shortcut: null };
export const readSearchProgress = (): Readonly<SearchProgress> => ({ ...progress });

const capacity = 1 << 16;
function createTable() {
  return {
    hashes: new Int32Array(capacity),
    checks: new Int32Array(capacity),
    // 0 is unused, 1–225 are the board points.
    moves: new Uint8Array(capacity),
  };
}

type Candidate = { index: number; score: number };
const byScore = (a: Candidate, b: Candidate) => b.score - a.score;
const actionAt = (index: number): GomokuAction => ({ type: "place", ...squares[index]! });

function leafScore(position: Position, seat: Seat, ply: number): number {
  if (position.empty === 0) return 0;
  if (seat === position.restricted && !position.hasLegalMove(seat)) return -WIN + ply;
  return evaluate(position, seat);
}

function search(
  position: Position,
  moves: number[],
  root: Seat,
  level: CpuLevel,
  random: () => number,
): Candidate[] {
  const opponent = 1 - root;
  const forks: number[] = [];
  // Include possible opposing forks even if the point is forbidden for us.
  for (let index = 0; index < squares.length; index++) {
    if (position.createsFork(index, opponent, false)) forks.push(index);
  }
  const candidates = moves
    .map((index) => {
      position.play(index, root);
      const safe = position.winningCounts[opponent] === 0;
      const stopsFork =
        safe &&
        (position.winningCounts[root]! > 0 ||
          !forks.some((point) => position.createsFork(point, opponent, true)));
      const score = -leafScore(position, opponent, 1);
      position.undo(index, root);
      return { index, score, safe, stopsFork };
    })
    .toSorted(byScore);
  progress.depth = 1;
  const safe = candidates.filter((candidate) => candidate.safe);
  const fallback = safe.length ? safe : candidates;
  const stopsFork = safe.filter((candidate) => candidate.stopsFork);
  const rootMoves =
    stopsFork.length > 0 &&
    stopsFork.length < fallback.length &&
    (level !== 1 || random() >= settings[1].miss)
      ? stopsFork
      : fallback;
  if (level === 1) return rootMoves;
  const config = settings[level];
  let selected: Candidate[] = rootMoves.slice(0, config.rootWidth);
  const table = level === 3 ? createTable() : null;

  function read(seat: Seat, depth: number, ply: number, alpha: number, beta: number): number {
    if (position.empty === 0) return 0;
    if (depth === 0) return leafScore(position, seat, ply);
    if (position.winningCounts[seat]! > 0) return WIN - ply - 1;
    const other = 1 - seat;
    const threat = position.winningMove(other);
    const hash = position.hash ^ seat;
    const check = position.checkHash;
    const slot = hash & (capacity - 1);
    const hint =
      table?.hashes[slot] === hash && table.checks[slot] === check ? table.moves[slot]! - 1 : -1;
    let replies: number[];
    if (threat >= 0) {
      if (position.winningCounts[other]! > 1 || !position.legal(threat, seat)) {
        return seat === position.restricted && !position.hasLegalMove(seat)
          ? -WIN + ply
          : -WIN + ply + 2;
      }
      replies = [threat];
    } else {
      replies = position.moves(seat);
      if (replies.length === 0) return -WIN + ply;
      replies = replies
        .map((index) => ({
          index,
          score: index === hint ? Infinity : position.priority(index, seat),
        }))
        .toSorted(byScore)
        .slice(0, config.width)
        .map(({ index }) => index);
    }
    let best = -Infinity;
    let bestMove = replies[0]!;
    for (const index of replies) {
      position.play(index, seat);
      const score = -read(other, depth - 1, ply + 1, -beta, -alpha);
      position.undo(index, seat);
      if (score > best) {
        best = score;
        bestMove = index;
      }
      alpha = Math.max(alpha, best);
      if (alpha >= beta) break;
    }
    if (table) {
      table.hashes[slot] = hash;
      table.checks[slot] = check;
      table.moves[slot] = bestMove + 1;
    }
    return best;
  }

  setWorkLimit(config.work);
  try {
    for (let depth = 2; depth <= Math.min(config.depth, position.empty); depth++) {
      let best = -Infinity;
      const layer = selected
        .map(({ index }) => {
          position.play(index, root);
          // A fail-low outside the sampling margin cannot enter the draw.
          const score = -read(opponent, depth - 1, 1, -Infinity, -best + config.margin + 1);
          position.undo(index, root);
          best = Math.max(best, score);
          return { index, score };
        })
        .toSorted(byScore);
      selected = layer;
      progress.depth = depth;
    }
  } catch (error) {
    if (error !== workLimitReached) throw error;
    // Discard the unfinished layer and its private position.
  }
  return selected;
}

export function chooseCpuAction(
  view: GomokuView,
  seat: Seat,
  level: CpuLevel,
  random: () => number,
): GomokuAction | null {
  resetWork();
  progress = { depth: 0, shortcut: null };
  let candidates: Candidate[];
  try {
    if (view.black === null || view.end !== null || view.turn !== seat) return null;
    const position = new Position(view, level === 3);
    const moves = position.moves(seat);
    if (moves.length === 0) return null;
    if (moves.length === 1) {
      progress.shortcut = "forced";
      return actionAt(moves[0]!);
    }
    const wins = moves.filter((index) => position.wins(index, seat));
    if (wins.length) {
      progress = { depth: 1, shortcut: "immediate_win" };
      candidates = wins.map((index) => ({ index, score: WIN }));
    } else {
      candidates = search(position, moves, seat, level, random);
    }
  } finally {
    stopCountingWork();
  }

  const first = candidates[0]!;
  const { margin, temperature } = settings[level];
  const weighted = candidates
    .filter(({ score }) => score >= first.score - margin)
    .map(({ index, score }) => ({ index, weight: Math.exp((score - first.score) / temperature) }));
  if (weighted.length === 1) return actionAt(first.index);

  let remaining = random() * weighted.reduce((sum, { weight }) => sum + weight, 0);
  for (const { index, weight } of weighted) {
    remaining -= weight;
    if (remaining <= 0) return actionAt(index);
  }
  return actionAt(first.index);
}
