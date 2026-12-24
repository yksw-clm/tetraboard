import type { Seat } from "@tetraboard/game-core";
import { legalMovesAt, type Square } from "../board.ts";
import type { ReversiAction, ReversiView } from "../game.ts";
import { readWork, resetWork, setWorkLimit, stopCountingWork, workLimitReached } from "../work.ts";
import { evaluate, WIN } from "./evaluate.ts";
import { advance, boardHashes, type Position } from "./position.ts";

export type CpuLevels = readonly [1, 2, 3];
export type CpuLevel = CpuLevels[number];

export type CpuSearchConfig = {
  depth: number;
  work: number;
  endgameEmpty: number;
  margin: number;
  temperature: number;
};

const settings = {
  1: { depth: 1, work: Infinity, endgameEmpty: 0, margin: 150, temperature: 40 },
  2: { depth: 3, work: 350_000, endgameEmpty: 0, margin: 18, temperature: 5 },
  3: { depth: 6, work: 6_000_000, endgameEmpty: 14, margin: 8, temperature: 2 },
} as const satisfies Record<CpuLevel, CpuSearchConfig>;

type SearchProgress = {
  depth: number;
  endgame: "not_attempted" | "incomplete" | "complete";
  shortcut: "forced" | "immediate_win" | null;
};

let progress: SearchProgress = { depth: 0, endgame: "not_attempted", shortcut: null };

export function readSearchProgress(): Readonly<SearchProgress> {
  return { ...progress };
}

const squareWeights = [
  [100, -20, 10, 5, 5, 10, -20, 100],
  [-20, -40, -5, -5, -5, -5, -40, -20],
  [10, -5, 1, 1, 1, 1, -5, 10],
  [5, -5, 1, 0, 0, 1, -5, 5],
  [5, -5, 1, 0, 0, 1, -5, 5],
  [10, -5, 1, 1, 1, 1, -5, 10],
  [-20, -40, -5, -5, -5, -5, -40, -20],
  [100, -20, 10, 5, 5, 10, -20, 100],
];
const priority = squareWeights.flat();

type Candidate = { move: Square; position: Position; initial: number; score: number };
const compare = (a: Candidate, b: Candidate) => b.score - a.score || b.initial - a.initial;

const solvedCapacity = 1 << 16;

function createSolvedTable() {
  return {
    valid: new Uint8Array(solvedCapacity),
    hashes: new Int32Array(solvedCapacity),
    checkHashes: new Int32Array(solvedCapacity),
    lower: new Float64Array(solvedCapacity),
    upper: new Float64Array(solvedCapacity),
  };
}

function search(
  input: Position & { turn: Seat },
  empty: number,
  config: CpuSearchConfig,
): Candidate[] {
  const root = input.turn;
  const workLimit = config.work;
  const rootCandidates = input.moves
    .map((move) => {
      const position = advance(input, move);
      const initial = evaluate(position, root, empty - 1);
      return { move, position, initial, score: initial };
    })
    .toSorted(compare);

  progress.depth = 1;
  const wins = rootCandidates.filter(({ score }) => score >= WIN);
  if (wins.length > 0) {
    progress.shortcut = "immediate_win";
    return wins;
  }
  if (config.depth === 1 || readWork() >= workLimit) return rootCandidates;

  let solved: ReturnType<typeof createSolvedTable> | undefined;

  function read(
    position: Position,
    remaining: number,
    depth: number,
    alpha: number,
    beta: number,
    full: boolean,
  ): number {
    const side = position.turn;
    if (side === null || depth === 0) return evaluate(position, root, remaining);
    const table = full && remaining >= 4 ? solved : undefined;
    const hash = position.hash! ^ side;
    const checkHash = position.checkHash!;
    const slot = hash & (solvedCapacity - 1);
    if (
      table?.valid[slot] &&
      table.hashes[slot] === hash &&
      table.checkHashes[slot] === checkHash
    ) {
      const lower = table.lower[slot]!;
      const upper = table.upper[slot]!;
      if (lower >= beta || lower === upper) return lower;
      if (upper <= alpha) return upper;
    }
    const originalAlpha = alpha;
    const originalBeta = beta;
    const maximizing = side === root;
    const { moves } = position;
    // 終局まで読むときは、応手が少ない手を先に読む。
    const children =
      full && remaining >= 7 ? moves.map((move) => advance(position, move)) : undefined;
    const mobility = (child: Position) =>
      child.turn === side ? -child.moves.length : child.moves.length;
    children?.sort((a, b) => mobility(a) - mobility(b));
    let best = maximizing ? -Infinity : Infinity;
    for (let i = 0; i < moves.length; i++) {
      const child = children?.[i] ?? advance(position, moves[i]!, remaining > 4);
      const score = read(child, remaining - 1, depth - 1, alpha, beta, full);
      if (maximizing) {
        best = Math.max(best, score);
        alpha = Math.max(alpha, best);
      } else {
        best = Math.min(best, score);
        beta = Math.min(beta, best);
      }
      if (alpha >= beta) break;
    }
    if (table) {
      table.valid[slot] = 1;
      table.hashes[slot] = hash;
      table.checkHashes[slot] = checkHash;
      table.lower[slot] = best <= originalAlpha ? -Infinity : best;
      table.upper[slot] = best >= originalBeta ? Infinity : best;
    }
    return best;
  }

  function readLayer(selected: readonly Candidate[], depth: number, full = false): Candidate[] {
    let best = -Infinity;
    // 抽選の範囲外では、真の評価の上限だけ分かればよい。
    return selected
      .map((candidate) => {
        const position = full
          ? { ...candidate.position, ...boardHashes(candidate.position.board) }
          : candidate.position;
        const score = read(
          position,
          empty - 1,
          depth - 1,
          best - config.margin - 1,
          Infinity,
          full,
        );
        best = Math.max(best, score);
        return { ...candidate, score };
      })
      .toSorted(compare);
  }

  let candidates = rootCandidates;
  setWorkLimit(workLimit);
  try {
    for (let depth = 2; depth <= Math.min(empty, config.depth); depth++) {
      candidates = readLayer(candidates, depth);
      progress.depth = depth;
    }
    if (config.endgameEmpty > 0 && empty <= config.endgameEmpty) {
      progress.endgame = "incomplete";
      if (empty > config.depth) {
        solved = createSolvedTable();
        candidates = readLayer(candidates, empty, true);
      }
      progress.endgame = "complete";
    }
  } catch (error) {
    if (error !== workLimitReached) throw error;
  }
  return candidates;
}

export function chooseCpuAction(
  view: ReversiView,
  seat: Seat,
  level: CpuLevel,
  random: () => number,
  workLimit: number = settings[level].work,
): ReversiAction | null {
  return chooseWithConfig(view, seat, { ...settings[level], work: workLimit }, random);
}

export function chooseWithConfig(
  view: ReversiView,
  seat: Seat,
  config: CpuSearchConfig,
  random: () => number,
): ReversiAction | null {
  resetWork();
  progress = { depth: 0, endgame: "not_attempted", shortcut: null };
  let candidates: Candidate[];
  try {
    if (view.black === null || view.end !== null || view.turn !== seat) return null;
    const emptyIndices: number[] = [];
    for (let index = 0; index < view.board.length; index++) {
      if (view.board[index] === null) emptyIndices.push(index);
    }
    const moves = legalMovesAt(view.board, seat, emptyIndices);
    if (moves.length === 0) return null;
    if (moves.length === 1) {
      progress.shortcut = "forced";
      return { type: "place", ...moves[0]! };
    }
    // 子局面では空きマスの一覧を使い回す。先に並べておけば、着手のたびに並べ直さずに済む。
    emptyIndices.sort((a, b) => priority[b]! - priority[a]!);
    candidates = search(
      { board: view.board, turn: seat, moves, passed: false, emptyIndices },
      emptyIndices.length,
      config,
    );
  } finally {
    stopCountingWork();
  }

  const first = candidates[0]!;
  const { margin, temperature } = config;
  const weighted = candidates
    .filter(({ score }) => score >= first.score - margin)
    .map(({ move, score }) => ({ move, weight: Math.exp((score - first.score) / temperature) }));
  if (weighted.length === 1) return { type: "place", ...first.move };

  let remaining = random() * weighted.reduce((sum, { weight }) => sum + weight, 0);
  for (const { move, weight } of weighted) {
    remaining -= weight;
    if (remaining <= 0) return { type: "place", ...move };
  }
  return { type: "place", ...first.move };
}
