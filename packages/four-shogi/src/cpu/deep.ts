import type { Seat } from "@tetraboard/game-core";
import { fromEngine, toEngine, type PlayAction } from "../action.ts";
import { sides, teamForSide } from "../engine/types.ts";
import type { FourShogiView } from "../rules.ts";
import { squares } from "./fast/board.ts";
import { createDeepEvaluator, type DeepWeights } from "./fast/evaluate.ts";
import { actionOf, FastPosition, FastWork, fastWorkLimit, type FastMove } from "./fast/position.ts";

export type DeepSearchConfig = {
  readonly shape: "deep";
  readonly strategy: "paranoid" | "maxn";
  readonly weights: DeepWeights;
  readonly depth: number;
  readonly rootWidth: number;
  readonly firstWidth?: number;
  readonly reusePlies?: number;
  readonly positionalOrdering?: boolean;
  readonly evalOrdering?: number;
  readonly quiescence?: number;
  readonly history?: boolean;
  readonly width: number;
  readonly work: number;
  readonly extensions: number;
  readonly margin: number;
  readonly temperature: number;
};

type OrderedMove = { move: FastMove; check: boolean; priority: number };
type Node = {
  moves: OrderedMove[];
  children: Map<FastMove, FastPosition>;
  evaluatedMoves?: OrderedMove[];
  best?: FastMove;
};

const quiescenceWidth = 4;

function quiet({ move, check }: OrderedMove): boolean {
  return !check && !move.captured && !move.promote;
}

function historyKey(side: number, { piece, to }: FastMove): string {
  return `${side}:${piece.kind}:${to}`;
}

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

function ordered(
  position: FastPosition,
  side: number,
  width: number,
  positional: boolean,
  full: boolean,
): OrderedMove[] {
  const checked = position.checks & (1 << side);
  return position
    .legalMoves()
    .map((move) => {
      const check = (position.checksAfter(move) & position.enemies[side]!) !== 0;
      const { x, y } = squares[move.to]!;
      const centrality = 8 - Math.abs(x - 4) - Math.abs(y - 4);
      const positionalBonus =
        positional && move.piece.kind !== "king" ? centrality - Number(move.from < 0) * 5 : 0;
      return {
        move,
        check,
        priority: (move.captured?.value ?? 0) * 2 + (move.promote ? 300 : 0) + positionalBonus,
      };
    })
    .toSorted((a, b) => Number(b.check) - Number(a.check) || b.priority - a.priority)
    .filter(({ move, check }, index) => full || checked || check || move.captured || index < width);
}

function search(input: FastPosition, config: DeepSearchConfig) {
  const root = sides.indexOf(input.state.turn!);
  const evaluateDeep = createDeepEvaluator(config.weights);
  const candidates: Candidate[] = [];
  const sort = (a: Candidate, b: Candidate) => b.score - a.score || b.initial - a.initial;
  let complete = candidates;
  let completedDepth = 0;
  // 反復深化の上位数手分だけ、局面と直前の最善手を使い回す。
  const nodes = new WeakMap<FastPosition, Node>();
  const history =
    config.history && config.strategy === "paranoid" ? new Map<string, number>() : undefined;
  const maximizingSide = (position: FastPosition, side: number) =>
    side === root ||
    (position.state.mode === "doubles" && teamForSide(sides[side]!) === teamForSide(sides[root]!));

  function settle(
    position: FastPosition,
    remaining: number,
    alpha: number,
    beta: number,
  ): readonly number[] {
    let best = evaluateDeep(position);
    if (remaining <= 0 || position.state.status === "finished") return best;
    const side = sides.indexOf(position.state.turn);
    if (position.checks & (1 << side)) return best;
    const maximizing = maximizingSide(position, side);
    const value = best[root]!;
    if (maximizing) alpha = Math.max(alpha, value);
    else beta = Math.min(beta, value);
    if (alpha >= beta) return best;

    const legal = position.legalMoves();
    position.work.spend(legal.length);
    const captures = legal
      .flatMap((move) => (move.captured ? [{ move, value: move.captured.value }] : []))
      .toSorted((a, b) => b.value - a.value)
      .slice(0, quiescenceWidth);
    for (const { move } of captures) {
      const values = settle(position.advance(move), remaining - 1, alpha, beta);
      const score = values[root]!;
      if (maximizing ? score > best[root]! : score < best[root]!) best = values;
      if (maximizing) alpha = Math.max(alpha, score);
      else beta = Math.min(beta, score);
      if (alpha >= beta) break;
    }
    return best;
  }

  function read(
    position: FastPosition,
    depth: number,
    extensions: number,
    alpha: number,
    beta: number,
    reuse: number,
    rootMove?: Candidate,
  ): readonly number[] {
    const { state } = position;
    if (state.status === "finished") return evaluateDeep(position);
    const side = sides.indexOf(state.turn);
    const checked = position.checks & (1 << side);
    const evalOrdering = !rootMove && depth >= (config.evalOrdering ?? Infinity);
    const paranoid = config.strategy === "paranoid";
    if (depth === 0) {
      if (!extensions || !checked)
        return paranoid && config.quiescence
          ? settle(position, config.quiescence, alpha, beta)
          : evaluateDeep(position);
      depth = 1;
      extensions--;
    }

    // 手番はチェックによる割り込みや脱落の結果も含め、進行後の局面から取る。
    const maximizing = maximizingSide(position, side);
    const full = !!history || config.evalOrdering !== undefined;
    let node = nodes.get(position);
    let moves =
      node?.moves ??
      ordered(position, side, config.width, config.positionalOrdering ?? false, full);
    if (reuse > 0) {
      position.work.spend();
      if (!node) {
        node = { moves, children: new Map() };
        nodes.set(position, node);
      }
    }
    if (rootMove && !maximizing) {
      // 幅外では即詰みを探す。合法手切れは探索対象の手を進めた場合に拾う。
      for (const move of position.legalMoves()) {
        if (position.isMateAfter(move, root)) {
          rootMove.refuted = true;
          return evaluateDeep(position);
        }
      }
    }

    let orderedChildren: Map<FastMove, FastPosition> | undefined;
    if (evalOrdering) {
      if (node?.evaluatedMoves) {
        moves = node.evaluatedMoves;
      } else {
        const evaluated = moves
          .filter(quiet)
          .map((entry) => {
            const child = node?.children.get(entry.move) ?? position.advance(entry.move);
            return { entry, child, value: evaluateDeep(child)[side]! };
          })
          .toSorted((a, b) => b.value - a.value);
        const selected = checked ? evaluated : evaluated.slice(0, config.width);
        const children = node?.children ?? new Map<FastMove, FastPosition>();
        for (const { entry, child } of selected) children.set(entry.move, child);
        orderedChildren = children;
        moves = [...moves.filter((entry) => !quiet(entry)), ...selected.map(({ entry }) => entry)];
        if (node) node.evaluatedMoves = moves;
      }
    } else if (full) {
      if (history && !rootMove) {
        position.work.spend(moves.length);
        moves = moves
          .map((entry) => ({
            ...entry,
            priority:
              entry.priority +
              (quiet(entry) ? (history.get(historyKey(side, entry.move)) ?? 0) : 0),
          }))
          .toSorted((a, b) => Number(b.check) - Number(a.check) || b.priority - a.priority);
      }
      moves = moves.filter(
        ({ move, check }, index) => checked || check || move.captured || index < config.width,
      );
    }

    let best: readonly number[] | undefined;
    let bestMove: FastMove | undefined;
    const bestBefore = node?.best;
    const previousBest = bestBefore && moves.find(({ move }) => move === bestBefore);
    for (const entry of previousBest
      ? [previousBest, ...moves.filter((other) => other !== previousBest)]
      : moves) {
      const { move } = entry;
      let child = orderedChildren?.get(move) ?? node?.children.get(move);
      if (!child) {
        child = position.advance(move);
        node?.children.set(move, child);
      }
      if (rootMove && !maximizing && !(child.active & (1 << root))) rootMove.refuted = true;
      const values = read(child, depth - 1, extensions, alpha, beta, reuse - 1);
      const value = values[root]!;
      const improves = paranoid
        ? !best || (maximizing ? value > best[root]! : value < best[root]!)
        : !best ||
          values[side]! > best[side]! ||
          (!maximizing && values[side] === best[side] && value < best[root]!);
      if (improves) {
        best = values;
        bestMove = move;
      }
      if (!paranoid) continue;
      if (maximizing) alpha = Math.max(alpha, value);
      else beta = Math.min(beta, value);
      if (alpha >= beta) {
        if (history && !rootMove && quiet(entry)) {
          position.work.spend();
          const key = historyKey(side, move);
          history.set(key, (history.get(key) ?? 0) + depth ** 2);
        }
        break;
      }
    }
    if (node && bestMove) node.best = bestMove;
    return best ?? evaluateDeep(position);
  }

  try {
    for (const move of input.legalMoves()) {
      const position = input.advance(move);
      const initial = evaluateDeep(position)[root]!;
      const candidate = { move, position, initial, score: initial, refuted: false };
      if (wins(position, root)) return { ranked: [candidate], completedDepth: 1 };
      candidates.push(candidate);
    }
    completedDepth = 1;
    complete = candidates.toSorted(sort);
    for (let depth = 2; depth <= config.depth; depth++) {
      // 根の全手を静的に比べてから、深さ 2 は上位と戦術手を幅に入れる。
      const selected =
        depth === 2
          ? complete.filter(
              ({ move }, index) =>
                index < (config.firstWidth ?? config.rootWidth) ||
                move.captured ||
                input.checksAfter(move) & input.enemies[root]!,
            )
          : complete;
      const round: Candidate[] = [];
      let best = -Infinity;
      try {
        for (const candidate of selected) {
          const next = { ...candidate };
          next.score =
            next.position.state.status === "finished"
              ? next.initial
              : read(
                  next.position,
                  depth - 1,
                  // 最初の応手の評価を揃えてから、次の反復で王手を延長する。
                  depth === 2 ? 0 : config.extensions,
                  depth === 2 || config.strategy === "maxn" ? -Infinity : best - config.margin - 1,
                  Infinity,
                  config.reusePlies ?? 0,
                  depth === 2 ? next : undefined,
                )[root]!;
          round.push(next);
          if (!next.refuted) best = Math.max(best, next.score);
        }
      } catch (error) {
        if (error !== fastWorkLimit) throw error;
        // 深さ 2 が打ち切られた場合も、反証されなかった評価済みの根を優先する。
        if (depth === 2 && round.some(({ refuted }) => !refuted)) complete = round;
        break;
      }
      const viable = round.filter(({ refuted }) => !refuted);
      complete = (viable.length ? viable : round).toSorted(sort).slice(0, config.rootWidth);
      completedDepth = depth;
    }
  } catch (error) {
    if (error !== fastWorkLimit) throw error;
  }
  const viable = complete.filter(({ refuted }) => !refuted);
  return { ranked: (viable.length ? viable : complete).toSorted(sort), completedDepth };
}

export type DeepChoice = {
  action: PlayAction | null;
  work: number;
  completedDepth: number;
  /** 速い進め方の候補に、view の合法手にない手があった。規則とのずれなので、呼び出し側が記録する。 */
  mismatch?: true;
};

function sameAction(left: PlayAction, right: PlayAction): boolean {
  if (left.type === "drop" || right.type === "drop")
    return (
      left.type === right.type &&
      left.to.x === right.to.x &&
      left.to.y === right.to.y &&
      (left as { piece: string }).piece === (right as { piece: string }).piece
    );
  return (
    left.from.x === right.from.x &&
    left.from.y === right.from.y &&
    left.to.x === right.to.x &&
    left.to.y === right.to.y &&
    left.promote === right.promote
  );
}

export function chooseDeepWithWork(
  view: FourShogiView,
  seat: Seat,
  config: DeepSearchConfig,
  random: () => number,
): DeepChoice {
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
      completedDepth: 0,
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
  const { ranked: searched, completedDepth } = search(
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
  // 速い進め方が規則とずれても、規則が断る手は選ばない（ADR 0079 の決定 2）。
  const ranked = searched.filter(({ move }) =>
    legalActions.some((action) => sameAction(action, fromEngine(actionOf(move)))),
  );
  const mismatch = ranked.length !== searched.length ? ({ mismatch: true } as const) : {};
  const first = ranked[0];
  if (!first)
    return {
      action: searched.length ? null : legalActions[0]!,
      work: work.used,
      completedDepth,
      ...mismatch,
    };
  const weighted = ranked
    .filter(({ score }) => score >= first.score - config.margin)
    .map(({ move, score }) => ({
      move,
      weight: Math.exp((score - first.score) / config.temperature),
    }));
  if (weighted.length === 1)
    return {
      action: fromEngine(actionOf(first.move)),
      work: work.used,
      completedDepth,
      ...mismatch,
    };
  let remaining = random() * weighted.reduce((sum, { weight }) => sum + weight, 0);
  for (const { move, weight } of weighted) {
    remaining -= weight;
    if (remaining <= 0)
      return { action: fromEngine(actionOf(move)), work: work.used, completedDepth, ...mismatch };
  }
  return { action: fromEngine(actionOf(first.move)), work: work.used, completedDepth, ...mismatch };
}
