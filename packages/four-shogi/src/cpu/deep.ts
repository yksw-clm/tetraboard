import type { Seat } from "@tetraboard/game-core";
import { fromEngine, toEngine, type PlayAction } from "../action.ts";
import { sides, teamForSide } from "../engine/types.ts";
import type { FourShogiView } from "../game.ts";
import { createDeepEvaluator } from "./fast/evaluate.ts";
import { actionOf, FastPosition, FastWork, fastWorkLimit, type FastMove } from "./fast/position.ts";

export type DeepSearchConfig = {
  readonly shape: "iterative-maxn";
  readonly depth: number;
  readonly rootWidth: number;
  readonly width: number;
  readonly work: number;
  readonly extensions: number;
  readonly margin: number;
  readonly temperature: number;
};

type Candidate = {
  move: FastMove;
  position: FastPosition;
  initial: number;
  score: number;
  refuted: boolean;
};

function wins(position: FastPosition, root: number): boolean {
  const { result } = position.state;
  if (result?.mode === "doubles") return result.winner === teamForSide(sides[root]!);
  return (
    result?.reason === "last_player" &&
    result.standings.some(({ side, rank }) => side === sides[root] && rank === 1)
  );
}

function ordered(position: FastPosition, side: number, width: number) {
  const checked = position.checks & (1 << side);
  return position
    .legalMoves()
    .map((move) => {
      const check = (position.checksAfter(move) & position.enemies[side]!) !== 0;
      return { move, check, priority: (move.captured?.value ?? 0) * 2 + (move.promote ? 300 : 0) };
    })
    .toSorted((a, b) => Number(b.check) - Number(a.check) || b.priority - a.priority)
    .filter(({ move, check }, index) => checked || check || move.captured || index < width);
}

function search(input: FastPosition, config: DeepSearchConfig): Candidate[] {
  const root = sides.indexOf(input.state.turn!);
  const evaluateDeep = createDeepEvaluator();
  const candidates: Candidate[] = [];
  const sort = (a: Candidate, b: Candidate) => b.score - a.score || b.initial - a.initial;
  let complete = candidates;

  function read(position: FastPosition, depth: number, extensions: number): readonly number[] {
    const { state } = position;
    if (state.status === "finished") return evaluateDeep(position);
    if (depth === 0) {
      const checked = position.checks & (1 << sides.indexOf(state.turn));
      if (!extensions || (!checked && !state.lastMove?.captured)) return evaluateDeep(position);
      depth = 1;
      extensions--;
    }
    return reply(position, depth, extensions);
  }

  function reply(position: FastPosition, depth: number, extensions: number, rootMove?: Candidate) {
    const side = sides.indexOf(position.state.turn!);
    const moves = ordered(position, side, config.width);
    const selected = rootMove ? new Set(moves.map(({ move }) => move)) : undefined;
    let best: readonly number[] | undefined;
    const examine = (child: FastPosition) => {
      const values = read(child, depth - 1, extensions);
      if (
        !best ||
        values[side]! > best[side]! ||
        (values[side] === best[side] && values[root]! < best[root]!)
      )
        best = values;
    };
    if (rootMove) {
      // 反証は幅の外も含めて先に調べ、延長が上限に達しても見つけた反証を残す。
      const children = new Map<FastMove, FastPosition>();
      for (const move of position.legalMoves()) {
        const child = position.advance(move);
        if (!(child.active & (1 << root))) rootMove.refuted = true;
        if (selected!.has(move)) children.set(move, child);
      }
      for (const { move } of moves) examine(children.get(move)!);
    } else {
      for (const { move } of moves) examine(position.advance(move));
    }
    return best ?? evaluateDeep(position);
  }

  try {
    for (const move of input.legalMoves()) {
      const position = input.advance(move);
      const initial = evaluateDeep(position)[root]!;
      const candidate = { move, position, initial, score: initial, refuted: false };
      if (wins(position, root)) return [candidate];
      candidates.push(candidate);
    }
    complete = candidates.toSorted(sort);
    for (let depth = 2; depth <= config.depth; depth++) {
      const round = complete
        .map((candidate) => {
          const { position } = candidate;
          const score =
            position.state.status === "finished"
              ? candidate.initial
              : depth === 2
                ? reply(position, 1, config.extensions, candidate)[root]!
                : read(position, depth - 1, config.extensions)[root]!;
          return { ...candidate, score };
        })
        .toSorted(sort);
      const viable = round.filter(({ refuted }) => !refuted);
      complete = (viable.length ? viable : round).slice(0, config.rootWidth);
    }
  } catch (error) {
    if (error !== fastWorkLimit) throw error;
  }
  const viable = complete.filter(({ refuted }) => !refuted);
  return (viable.length ? viable : complete).toSorted(sort);
}

export function chooseDeepWithWork(
  view: FourShogiView,
  seat: Seat,
  config: DeepSearchConfig,
  random: () => number,
): { action: PlayAction | null; work: number } {
  if (
    view.status !== "playing" ||
    view.sides?.[seat] !== view.turn ||
    view.legalActions.length <= 1
  )
    return {
      action:
        view.status === "playing" && view.sides?.[seat] === view.turn
          ? (view.legalActions[0] ?? null)
          : null,
      work: 0,
    };
  const {
    sides: _sides,
    clock: _clock,
    legalActions,
    forbiddenActions: _forbidden,
    lastMove,
    ...state
  } = view;
  const work = new FastWork(config.work);
  const ranked = search(
    new FastPosition(
      {
        ...state,
        repetitions: {},
        lastMove: lastMove && { ...lastMove, action: toEngine(lastMove.action) },
      },
      work,
    ),
    config,
  );
  const first = ranked[0];
  if (!first) return { action: legalActions[0]!, work: work.used };
  const weighted = ranked
    .filter(({ score }) => score >= first.score - config.margin)
    .map(({ move, score }) => ({
      move,
      weight: Math.exp((score - first.score) / config.temperature),
    }));
  if (weighted.length === 1) return { action: fromEngine(actionOf(first.move)), work: work.used };
  let remaining = random() * weighted.reduce((sum, { weight }) => sum + weight, 0);
  for (const { move, weight } of weighted) {
    remaining -= weight;
    if (remaining <= 0) return { action: fromEngine(actionOf(move)), work: work.used };
  }
  return { action: fromEngine(actionOf(first.move)), work: work.used };
}
