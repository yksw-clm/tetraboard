import type { Seat } from "@tetraboard/game-core";
import { MOVE_LIMIT } from "../engine/adjudication.ts";
import type { ShogiAction, ShogiView } from "../rules.ts";
import { resetWork, setWorkLimit, stopCountingWork, workLimitReached } from "../work.ts";
import { evaluate, values, WIN } from "./evaluate.ts";
import { SearchPosition, decode, encode } from "./position.ts";

export type CpuLevels = readonly [1, 2, 3];
export type CpuLevel = CpuLevels[number];

export const settings = {
  1: {
    depth: 1,
    quietDepth: 1,
    rootWidth: Infinity,
    width: Infinity,
    work: 1_000_000,
    margin: 300,
    temperature: 100,
  },
  2: {
    depth: 2,
    quietDepth: 1,
    rootWidth: 12,
    width: Infinity,
    work: 3_500_000,
    margin: 40,
    temperature: 13,
  },
  3: {
    depth: 4,
    quietDepth: 3,
    rootWidth: 16,
    width: 14,
    work: 3_500_000,
    margin: 12,
    temperature: 4,
  },
} as const;

type SearchProgress = {
  depth: number;
  shortcut: "forced" | "immediate_win" | "declaration" | null;
  stopped: "work" | null;
};
let progress: SearchProgress = { depth: 0, shortcut: null, stopped: null };
export const readSearchProgress = (): Readonly<SearchProgress> => ({ ...progress });

const tableSize = 1 << 16;
function createTable() {
  return {
    keys: new Int32Array(tableSize),
    checks: new Int32Array(tableSize),
    moves: new Uint16Array(tableSize),
  };
}

type Candidate = { move: number; score: number };
const byScore = (a: Candidate, b: Candidate) => b.score - a.score;

function readPosition(
  position: SearchPosition,
  moves: number[],
  level: CpuLevel,
  moveNumber: number,
): Candidate[] {
  const config = settings[level];
  const roots: Candidate[] = [];
  const safe: Candidate[] = [];
  const rootHash = position.hash;
  const rootCheck = position.checkHash;
  for (const move of moves) {
    const captured = position.play(move);
    const check = position.inCheck();
    if (check && !position.hasMove()) {
      progress = { depth: 1, shortcut: "immediate_win", stopped: null };
      return [{ move, score: WIN }];
    }
    const draw = moveNumber + 1 >= MOVE_LIMIT && !check;
    const candidate = { move, score: draw ? 0 : -evaluate(position) };
    roots.push(candidate);
    if (level > 1 && (draw || !position.hasMateInOne())) safe.push(candidate);
    position.undo(move, captured);
  }
  progress.depth = 1;
  const rootOrder = (safe.length > 0 ? safe : roots).toSorted(byScore);

  let selected = rootOrder.slice(0, config.rootWidth);
  const table = level === 3 ? createTable() : null;
  const killers = new Uint16Array(16);
  const path = [rootHash];
  const checks = [rootCheck];

  function read(
    depth: number,
    quietDepth: number,
    ply: number,
    alpha: number,
    beta: number,
  ): number {
    const { hash, checkHash } = position;
    for (let i = 0; i < ply; i++) {
      if (path[i] === hash && checks[i] === checkHash) return 0;
    }
    path[ply] = hash;
    checks[ply] = checkHash;

    const checked = position.inCheck();
    if (moveNumber + ply >= MOVE_LIMIT && !checked) return 0;
    const quiet = depth === 0;
    if (quiet && quietDepth < 0)
      return checked && !position.hasMove() ? -WIN + ply : evaluate(position);

    let best = -Infinity;
    if (quiet && !checked) {
      best = evaluate(position);
      if (best >= beta) return best;
      alpha = Math.max(alpha, best);
      if (quietDepth === 0) return best;
    }
    const replies = position.moves(quiet && !checked ? "captures" : "all");
    if (!replies.length) {
      if (!quiet || checked || !position.hasMove()) return -WIN + ply;
      return best;
    }
    const slot = hash & (tableSize - 1);
    const hint =
      table?.keys[slot] === hash && table.checks[slot] === checkHash
        ? table.moves[slot]
        : undefined;
    const checksFirst = !quiet ? new Set(position.moves("checks")) : null;
    const ordered = replies
      .map((move) => {
        const captured = position.capture(move);
        const score =
          move === hint
            ? 100_000
            : (captured
                ? 10_000 + values[captured & 31]! * 4 - values[position.movingPiece(move) & 31]!
                : 0) +
              (position.promotes(move) ? 1_000 : 0) +
              (checksFirst?.has(move) ? 800 : 0) +
              (killers[ply] === move ? 500 : 0);
        return { move, score };
      })
      .toSorted(byScore);

    let bestMove = ordered[0]!.move;
    const width = quiet || checked ? Infinity : config.width;
    for (let index = 0; index < Math.min(width, ordered.length); index++) {
      const { move } = ordered[index]!;
      const captured = position.play(move);
      const score = -read(
        Math.max(0, depth - 1),
        quietDepth - Number(quiet),
        ply + 1,
        -beta,
        -alpha,
      );
      position.undo(move, captured);
      if (score > best) {
        best = score;
        bestMove = move;
      }
      alpha = Math.max(alpha, best);
      if (alpha >= beta) {
        if (!captured && !quiet) killers[ply] = move;
        break;
      }
    }
    if (table && !quiet) {
      table.keys[slot] = hash;
      table.checks[slot] = checkHash;
      table.moves[slot] = bestMove;
    }
    return best;
  }

  setWorkLimit(config.work);
  try {
    // 1 手だけ読むレベルは、静止探索だけを足した段を 1 回読む。
    for (let depth = config.depth === 1 ? 1 : 2; depth <= config.depth; depth++) {
      let best = -Infinity;
      const layer = selected
        .map(({ move }) => {
          const captured = position.play(move);
          // 抽選範囲に入らない手は、上界が判明した段階で読みを打ち切る。
          const score = -read(
            depth - 1,
            config.quietDepth,
            1,
            -Infinity,
            -best + config.margin + 1,
          );
          position.undo(move, captured);
          best = Math.max(best, score);
          return { move, score };
        })
        .toSorted(byScore);
      selected = layer;
      progress.depth = depth;
    }
  } catch (error) {
    if (error !== workLimitReached) throw error;
    progress.stopped = "work";
  }
  return selected;
}

export function chooseCpuAction(
  view: ShogiView,
  seat: Seat,
  level: CpuLevel,
  random: () => number,
): ShogiAction | null {
  resetWork();
  progress = { depth: 0, shortcut: null, stopped: null };
  let candidates: Candidate[];
  try {
    if (view.status !== "playing" || view.sides?.[seat] !== view.turn) return null;
    if (view.declaration?.eligible && view.declaration.outcome === "win") {
      progress.shortcut = "declaration";
      return { type: "declare" };
    }
    if (view.legalActions.length === 0) return null;
    if (view.legalActions.length === 1) {
      progress.shortcut = "forced";
      return view.legalActions[0]!;
    }
    const position = new SearchPosition(view);
    candidates = readPosition(position, view.legalActions.map(encode), level, view.moveNumber);
  } finally {
    stopCountingWork();
  }
  const best = candidates[0]!;
  const { margin, temperature } = settings[level];
  const weighted = candidates
    .filter(({ score }) => score >= best.score - margin)
    .map(({ move, score }) => ({ move, weight: Math.exp((score - best.score) / temperature) }));
  if (weighted.length === 1) return decode(best.move);
  let remaining = random() * weighted.reduce((sum, { weight }) => sum + weight, 0);
  for (const { move, weight } of weighted) {
    remaining -= weight;
    if (remaining <= 0) return decode(move);
  }
  return decode(best.move);
}
