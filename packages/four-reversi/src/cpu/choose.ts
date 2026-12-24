import type { Seat } from "@tetraboard/game-core";
import type { Square } from "../board.ts";
import type { FourReversiAction, FourReversiView } from "../game.ts";
import { readWork, resetWork, setWorkLimit, stopCountingWork, workLimitReached } from "../work.ts";
import { evaluate, WIN } from "./evaluate.ts";
import { advance, fromView, type Position } from "./position.ts";

export type CpuLevels = readonly [1, 2, 3];
export type CpuLevel = CpuLevels[number];

export type CpuSearchConfig = {
  readonly shape: "shallow" | "maxn" | "paranoid";
  readonly depth: number;
  readonly rootWidth: number;
  readonly width: number;
  readonly work: number;
  readonly endgameEmpty: number;
  readonly margin: number;
  readonly temperature: number;
};

const levelConfigs = {
  1: {
    shape: "shallow",
    depth: 1,
    rootWidth: Infinity,
    width: 0,
    work: Infinity,
    endgameEmpty: 0,
    margin: 150,
    temperature: 40,
  },
  2: {
    shape: "maxn",
    endgameEmpty: 0,
    depth: 2,
    rootWidth: 10,
    width: Infinity,
    work: 40_000,
    margin: 40,
    temperature: 10,
  },
  3: {
    shape: "paranoid",
    endgameEmpty: 8,
    depth: 4,
    rootWidth: 16,
    width: 8,
    work: 600_000,
    margin: 10,
    temperature: 3,
  },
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

export const squareWeights = [
  [100, -20, 10, 5, 5, 10, -20, 100],
  [-20, -40, -5, -5, -5, -5, -40, -20],
  [10, -5, 1, 1, 1, 1, -5, 10],
  [5, -5, 1, 0, 0, 1, -5, 5],
  [5, -5, 1, 0, 0, 1, -5, 5],
  [10, -5, 1, 1, 1, 1, -5, 10],
  [-20, -40, -5, -5, -5, -5, -40, -20],
  [100, -20, 10, 5, 5, 10, -20, 100],
];
const priority = ({ x, y }: Square) => squareWeights[y]![x]!;

type Candidate = { move: Square; position: Position; initial: number; score: number };
const compare = (a: Candidate, b: Candidate) => b.score - a.score || b.initial - a.initial;

function search(input: Position & { turn: Seat }, config: CpuSearchConfig): Candidate[] {
  const root = input.turn;
  const rootCandidates = input.moves
    .map((move) => {
      const position = advance(input, move);
      const initial = evaluate(position)[root]!;
      return { move, position, initial, score: initial };
    })
    .toSorted(compare);

  // 終局の評価が WIN 以上になるのは、単独 1 位かチームの勝ち。
  progress.depth = 1;
  const wins = rootCandidates.filter(
    ({ position, score }) => position.turn === null && score >= WIN,
  );
  if (wins.length > 0) {
    progress.shortcut = "immediate_win";
    return wins;
  }
  if (config.shape === "shallow" || readWork() >= config.work) return rootCandidates;
  function read(
    position: Position,
    depth: number,
    alpha: number,
    beta: number,
    full: boolean,
  ): number {
    const side = position.turn;
    if (side === null || depth === 0) return evaluate(position)[root]!;
    const maximizing =
      input.mode === "singles" ? side === root : input.teams[side] === input.teams[root];
    const moves = position.moves.toSorted((a, b) => priority(b) - priority(a));
    let best = maximizing ? -Infinity : Infinity;
    for (const move of full ? moves : moves.slice(0, config.width)) {
      const score = read(advance(position, move), depth - 1, alpha, beta, full);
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

  function maxNReply(position: Position): number {
    const side = position.turn;
    if (side === null) return evaluate(position)[root]!;
    let best: number[] | undefined;
    const width = Math.min(config.width, position.moves.length);
    for (let index = 0; index < width; index++) {
      const reply = position.moves[index]!;
      const scores = evaluate(advance(position, reply));
      if (!best || scores[side]! > best[side]!) best = scores;
    }
    return best![root]!;
  }

  function readLayer(selected: readonly Candidate[], depth: number, full: boolean): Candidate[] {
    let best = -Infinity;
    // 乱択の範囲より低い手は、上限値だけ分かれば候補から外せる。
    return selected
      .map((candidate) => {
        const score =
          config.shape === "maxn"
            ? maxNReply(candidate.position)
            : read(candidate.position, depth - 1, best - config.margin - 1, Infinity, full);
        best = Math.max(best, score);
        return { ...candidate, score };
      })
      .toSorted(compare);
  }

  let candidates = rootCandidates;
  setWorkLimit(config.work);
  try {
    for (let depth = 2; depth <= config.depth; depth++) {
      candidates = readLayer(candidates.slice(0, config.rootWidth), depth, false);
      progress.depth = depth;
    }
    if (
      config.shape === "paranoid" &&
      config.endgameEmpty > 0 &&
      input.empty <= config.endgameEmpty
    ) {
      progress.endgame = "incomplete";
      const searched = new Set(candidates.map(({ move }) => move));
      const omitted = rootCandidates.filter(({ move }) => !searched.has(move));
      candidates = readLayer([...candidates, ...omitted], input.empty, true);
      progress.endgame = "complete";
    }
  } catch (error) {
    if (error !== workLimitReached) throw error;
  }
  return candidates;
}

export function chooseCpuAction(
  view: FourReversiView,
  seat: Seat,
  level: CpuLevel,
  random: () => number,
): FourReversiAction | null {
  return chooseWithConfig(view, seat, levelConfigs[level], random);
}

export function chooseWithConfig(
  view: FourReversiView,
  seat: Seat,
  config: CpuSearchConfig,
  random: () => number,
): FourReversiAction | null {
  resetWork();
  progress = { depth: 0, endgame: "not_attempted", shortcut: null };
  let candidates: Candidate[];
  try {
    const position = fromView(view);
    if (!position || position.turn !== seat || position.moves.length === 0) return null;
    if (position.moves.length === 1) {
      progress.shortcut = "forced";
      return { type: "place", ...position.moves[0]! };
    }
    candidates = search({ ...position, turn: seat }, config);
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
