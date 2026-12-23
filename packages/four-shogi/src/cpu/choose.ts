import type { Seat } from "@tetraboard/game-core";
import { fromEngine, toEngine, type PlayAction } from "../action.ts";
import { isInCheck } from "../engine/board.ts";
import type { OrdinaryMove } from "../engine/moves.ts";
import { applyLegalMove, getLegalMoves } from "../engine/transition.ts";
import { areEnemies, sides, teamForSide, type FourShogiState, type Side } from "../engine/types.ts";
import {
  addWork,
  readWork,
  resetWork,
  setWorkLimit,
  stopCountingWork,
  workLimitReached,
} from "../engine/work.ts";
import type { FourShogiView } from "../rules.ts";
import { evaluate, pieceValue } from "./evaluate.ts";

export type CpuLevels = readonly [1, 2, 3];
export type CpuLevel = CpuLevels[number];
export type CpuSearchConfig = {
  readonly shape: "shallow" | "maxn" | "paranoid";
  readonly depth: number;
  readonly rootWidth: number;
  readonly width: number;
  readonly work: number;
  readonly extendCheck: boolean;
  readonly temperature: number;
  readonly margin: number;
  readonly risk: number;
};

const settings = {
  1: {
    shape: "shallow",
    extendCheck: false,
    depth: 1,
    rootWidth: Infinity,
    width: 0,
    work: Infinity,
    temperature: 120,
    margin: 400,
    risk: 0.5,
  },
  2: {
    shape: "maxn",
    extendCheck: false,
    depth: 2,
    rootWidth: 16,
    width: 8,
    work: 150_000,
    temperature: 30,
    margin: 80,
    risk: 1,
  },
  3: {
    shape: "paranoid",
    extendCheck: true,
    depth: 4,
    rootWidth: 24,
    width: 8,
    work: 400_000,
    temperature: 8,
    margin: 20,
    risk: 1,
  },
} satisfies Record<CpuLevel, CpuSearchConfig>;

type Candidate = {
  move: OrdinaryMove;
  state: FourShogiState;
  initial: number;
  score: number;
  index: number;
};

function isWin(state: FourShogiState, root: Side): boolean {
  if (state.status !== "finished") return false;
  const result = state.result;
  if (result.mode === "doubles") return result.winner === teamForSide(root);
  return (
    result.reason === "last_player" &&
    result.standings.some(({ side, rank }) => side === root && rank === 1)
  );
}

function givesCheck(move: OrdinaryMove, side: Side): boolean {
  return sides.some(
    (other) => areEnemies(move.state.mode, side, other) && isInCheck(move.state, other),
  );
}

function priority({ captured, action }: OrdinaryMove): number {
  return (
    (captured ? pieceValue(captured) * 2 : 0) +
    (action.type === "movePiece" && action.promote ? 300 : 0)
  );
}

function legalMoves(state: FourShogiState) {
  addWork(5);
  return getLegalMoves(state);
}
function advance(state: FourShogiState, side: Side, move: OrdinaryMove) {
  addWork(5);
  return applyLegalMove(state, side, move).state;
}

function search(input: FourShogiState & { turn: Side }, config: CpuSearchConfig): Candidate[] {
  const root = input.turn;
  const score = (state: FourShogiState) => {
    addWork(5);
    return evaluate(state, config.risk);
  };
  // 根は全手を確定する。重い局面でも即勝ちを取りこぼさない。
  let candidates = legalMoves(input).map((move, index) => {
    const state = advance(input, root, move);
    const initial = score(state)[root];
    return { move, state, initial, score: initial, index };
  });
  const winners = candidates.filter(({ state }) => isWin(state, root));
  if (winners.length > 0) return winners;
  const sortCandidates = (a: Candidate, b: Candidate) =>
    b.score - a.score || b.initial - a.initial || a.index - b.index;
  candidates = candidates.toSorted(sortCandidates);
  if (config.shape === "shallow" || candidates.length <= 1 || readWork() >= config.work)
    return candidates;

  function read(state: FourShogiState, depth: number, alpha: number, beta: number): number {
    if (depth === 0 || state.status === "finished") return score(state)[root];
    const side = state.turn;
    const maximizing = !areEnemies(state.mode, root, side);
    const moves = legalMoves(state).toSorted((a, b) => priority(b) - priority(a));
    const checked = isInCheck(state, side);
    let best = maximizing ? -Infinity : Infinity;
    for (const [index, move] of moves.entries()) {
      if (index >= config.width && !checked && !move.captured && !givesCheck(move, side)) continue;
      const value = read(advance(state, side, move), depth - 1, alpha, beta);
      if (maximizing) {
        best = Math.max(best, value);
        alpha = Math.max(alpha, best);
      } else {
        best = Math.min(best, value);
        beta = Math.min(beta, best);
      }
      if (alpha >= beta) break;
    }
    return moves.length > 0 ? best : score(state)[root];
  }

  function maxNReply(state: FourShogiState): number {
    if (state.status === "finished") return score(state)[root];
    const side = state.turn;
    const moves = legalMoves(state).toSorted((a, b) => priority(b) - priority(a));
    const checked = isInCheck(state, side);
    let best: ReturnType<typeof evaluate> | undefined;
    for (const [index, move] of moves.entries()) {
      if (index >= config.width && !checked && !move.captured) continue;
      const scores = score(advance(state, side, move));
      if (!best || scores[side] > best[side]) best = scores;
    }
    return best?.[root] ?? score(state)[root];
  }

  setWorkLimit(config.work);
  try {
    const checked = config.extendCheck && isInCheck(input, root);
    for (let depth = 2; depth <= config.depth; depth++) {
      const selected = candidates.filter(
        ({ move }, index) =>
          index < config.rootWidth ||
          move.captured ||
          (config.extendCheck && (checked || givesCheck(move, root))),
      );
      // 各深さの全候補が揃ってから、前の深さの結果を置き換える。
      candidates = selected
        .map((candidate) => ({
          ...candidate,
          score:
            config.shape === "maxn"
              ? maxNReply(candidate.state)
              : read(candidate.state, depth - 1, -Infinity, Infinity),
        }))
        .toSorted(sortCandidates);
    }
  } catch (error) {
    if (error !== workLimitReached) throw error;
  }
  return candidates;
}

export function chooseCpuAction(
  view: FourShogiView,
  seat: Seat,
  level: CpuLevel,
  random: () => number,
): PlayAction | null {
  return chooseWithConfig(view, seat, settings[level], random);
}

export function chooseWithConfig(
  view: FourShogiView,
  seat: Seat,
  config: CpuSearchConfig,
  random: () => number,
): PlayAction | null {
  resetWork();
  let candidates: Candidate[];
  try {
    if (view.status !== "playing" || view.sides?.[seat] !== view.turn) return null;
    const {
      sides: _sides,
      clock: _clock,
      legalActions: _legal,
      forbiddenActions: _forbidden,
      lastMove,
      ...position
    } = view;
    candidates = search(
      {
        ...position,
        repetitions: {},
        lastMove: lastMove && { ...lastMove, action: toEngine(lastMove.action) },
      },
      config,
    );
  } finally {
    stopCountingWork();
  }

  const first = candidates[0];
  if (!first) return null;
  if (candidates.length === 1) return fromEngine(first.move.action);

  const { margin, temperature } = config;
  const weighted = candidates
    .filter(({ score }) => score >= first.score - margin)
    .map(({ move, score }) => ({
      move,
      weight: Math.exp((score - first.score) / temperature),
    }));
  let remaining = random() * weighted.reduce((sum, { weight }) => sum + weight, 0);
  for (const { move, weight } of weighted) {
    remaining -= weight;
    if (remaining <= 0) return fromEngine(move.action);
  }
  return fromEngine(first.move.action);
}
