import type { Seat } from "@tetraboard/game-core";
import { SIZE } from "../board.ts";
import type { FourReversiAction, FourReversiView } from "../game.ts";
import { seats } from "../turn.ts";
import { squareWeights } from "./choose.ts";
import { createDeepEvaluator, type DeepWeights } from "./fast/evaluate.ts";
import { boardSize, FastPosition, FastWork, fastWorkLimit } from "./fast/position.ts";

export type DeepSearchConfig = {
  readonly shape: "deep";
  readonly strategy: "brs" | "paranoid";
  readonly weights: DeepWeights;
  readonly depth: number;
  readonly rootWidth: number;
  readonly width: number;
  readonly work: number;
  readonly endgameEmpty: number;
  readonly margin: number;
  readonly temperature: number;
};

export type DeepChoice = {
  action: FourReversiAction | null;
  work: number;
  depth: number;
  endgame: "not_attempted" | "incomplete" | "complete";
  shortcut: "forced" | "immediate_win" | null;
  mismatch: boolean;
};

function moveBuffer(capacity: number) {
  return {
    squares: new Uint8Array(capacity),
    owners: new Uint8Array(capacity),
    scores: new Float64Array(capacity),
  };
}

function sortMoves({ squares, owners, scores }: ReturnType<typeof moveBuffer>, count: number) {
  for (let index = 1; index < count; index++) {
    const square = squares[index]!;
    const owner = owners[index]!;
    const score = scores[index]!;
    let target = index;
    while (target > 0 && scores[target - 1]! < score) {
      squares[target] = squares[target - 1]!;
      owners[target] = owners[target - 1]!;
      scores[target] = scores[target - 1]!;
      target--;
    }
    squares[target] = square;
    owners[target] = owner;
    scores[target] = score;
  }
}

const priorities = Int8Array.from(squareWeights.flat());
const actionOf = (square: number): FourReversiAction => ({
  type: "place",
  x: square % SIZE,
  y: Math.floor(square / SIZE),
});

function readMove(board: FastPosition, square: number, owner: Seat, next: () => number): number {
  board.withTurn(owner);
  try {
    board.play(square);
    try {
      return next();
    } finally {
      board.undo();
    }
  } finally {
    board.undoTurn();
  }
}

export function chooseDeepWithWork(
  view: FourReversiView,
  root: Seat,
  config: DeepSearchConfig,
  random: () => number,
): DeepChoice {
  const result: DeepChoice = {
    action: null,
    work: 0,
    depth: 0,
    endgame: "not_attempted",
    shortcut: null,
    mismatch: false,
  };
  if (view.end !== null || view.turn !== root || view.legalMoves.length === 0) return result;
  if (view.legalMoves.length === 1)
    return { ...result, action: { type: "place", ...view.legalMoves[0]! }, shortcut: "forced" };

  const input = FastPosition.fromView(view, new FastWork(config.work));
  if (!input) return result;
  const position = input;
  const evaluate = createDeepEvaluator(root, config.weights);
  const buffers = Array.from({ length: Math.max(config.depth, position.empty) + 1 }, () =>
    moveBuffer(boardSize * 3),
  );
  const rootMoves = moveBuffer(boardSize);
  const layer = moveBuffer(boardSize);
  const history = new Int32Array(4 * boardSize);
  const weights = new Float64Array(boardSize);
  const legal = new Uint8Array(boardSize);
  for (const { x, y } of view.legalMoves) legal[y * SIZE + x] = 1;

  function read(
    board: FastPosition,
    depth: number,
    alpha: number,
    beta: number,
    brs: boolean,
    rootLayer: boolean,
    full: boolean,
    skipped = false,
  ): number {
    const turn = board.turn;
    if (turn === null || depth === 0) return evaluate(board);
    const maximizing = brs ? rootLayer : turn === root;
    const moves = buffers[depth]!;
    let count = 0;
    if (!brs) {
      count = board.legalMoves(moves.squares);
      moves.owners.fill(turn, 0, count);
    } else {
      for (const owner of seats) {
        if (!board.active[owner] || (owner === root) !== rootLayer) continue;
        board.withTurn(owner);
        let added: number;
        try {
          added = board.legalMoves(moves.squares, count);
        } finally {
          board.undoTurn();
        }
        moves.owners.fill(owner, count, count + added);
        count += added;
      }
    }
    if (count === 0) {
      return skipped || !brs
        ? evaluate(board, true)
        : read(board, depth, alpha, beta, brs, !rootLayer, full, true);
    }
    for (let index = 0; index < count; index++) {
      const square = moves.squares[index]!;
      const owner = moves.owners[index]!;
      moves.scores[index] =
        depth >= 3 && !full
          ? (maximizing ? 1 : -1) * readMove(board, square, owner, () => evaluate(board))
          : history[owner * boardSize + square]! + priorities[square]!;
    }
    sortMoves(moves, count);
    let best = maximizing ? -Infinity : Infinity;
    const width = full ? count : Math.min(count, config.width);
    for (let index = 0; index < width; index++) {
      const square = moves.squares[index]!;
      const owner = moves.owners[index]!;
      const score = readMove(board, square, owner, () =>
        read(board, depth - 1, alpha, beta, brs, !rootLayer, full),
      );
      if (maximizing) {
        best = Math.max(best, score);
        alpha = Math.max(alpha, best);
      } else {
        best = Math.min(best, score);
        beta = Math.min(beta, best);
      }
      if (alpha >= beta) {
        history[owner * boardSize + square]! += depth * depth;
        break;
      }
    }
    return best;
  }

  function readLayer(count: number, depth: number, full: boolean) {
    let best = -Infinity;
    const brs = !full && config.strategy === "brs";
    for (let index = 0; index < count; index++) {
      const square = rootMoves.squares[index]!;
      layer.squares[index] = square;
      const alpha = best - config.margin - 1;
      const score = readMove(position, square, root, () =>
        read(position, depth - 1, alpha, Infinity, brs, false, full),
      );
      layer.scores[index] = score;
      best = Math.max(best, score);
    }
    sortMoves(layer, count);
    rootMoves.squares.set(layer.squares.subarray(0, count));
    rootMoves.scores.set(layer.scores.subarray(0, count));
  }

  let rootCount = 0;
  let scored = 0;
  let wins = 0;
  let chosenCount = 0;
  function orderRoot(count: number) {
    if (wins) {
      let next = 0;
      for (let index = 0; index < count; index++) {
        if (!rootMoves.owners[index]) continue;
        rootMoves.squares[next] = rootMoves.squares[index]!;
        rootMoves.scores[next++] = rootMoves.scores[index]!;
      }
    }
    sortMoves(rootMoves, wins || count);
    chosenCount = wins || count;
  }
  try {
    const generated = position.legalMoves(layer.squares);
    for (let index = 0; index < generated; index++) {
      const square = layer.squares[index]!;
      if (!legal[square]) {
        result.mismatch = true;
        continue;
      }
      legal[square] = 0;
      rootMoves.squares[rootCount++] = square;
    }
    result.mismatch ||= rootCount !== view.legalMoves.length;
    for (; scored < rootCount; scored++) {
      const square = rootMoves.squares[scored]!;
      rootMoves.scores[scored] = readMove(position, square, root, () => {
        const score = evaluate(position);
        if (
          position.turn === null &&
          seats.every(
            (seat) =>
              seat === root ||
              !position.active[seat] ||
              position.counts[seat]! < position.counts[root]!,
          )
        ) {
          rootMoves.owners[scored] = 1;
          wins++;
        }
        return score;
      });
    }
    orderRoot(rootCount);
    result.depth = rootCount ? 1 : 0;
    if (wins) result.shortcut = "immediate_win";
    if (rootCount > 0 && wins === 0) {
      const endgame = config.endgameEmpty > 0 && position.empty <= config.endgameEmpty;
      const target = endgame ? Math.min(4, config.depth) : config.depth;
      for (let depth = 2; depth <= target; depth++) {
        const count = depth < 3 ? rootCount : Math.min(rootCount, config.rootWidth);
        readLayer(count, depth, false);
        chosenCount = count;
        result.depth = depth;
      }
      if (endgame) {
        result.endgame = "incomplete";
        readLayer(rootCount, position.empty, true);
        chosenCount = rootCount;
        result.endgame = "complete";
      }
    }
  } catch (error) {
    if (error !== fastWorkLimit) throw error;
    if (result.depth === 0 && scored > 0) {
      orderRoot(scored);
      if (wins) result.shortcut = "immediate_win";
    }
  }

  result.work = position.work.used;
  if (!chosenCount) {
    if (!result.mismatch) result.action = { type: "place", ...view.legalMoves[0]! };
    return result;
  }
  const best = rootMoves.scores[0]!;
  let sum = 0;
  let eligible = 0;
  while (eligible < chosenCount && rootMoves.scores[eligible]! >= best - config.margin) {
    const weight = Math.exp((rootMoves.scores[eligible]! - best) / config.temperature);
    weights[eligible++] = weight;
    sum += weight;
  }
  let chosen = 0;
  if (eligible > 1) {
    let remaining = random() * sum;
    for (let index = 0; index < eligible; index++) {
      remaining -= weights[index]!;
      if (remaining <= 0) {
        chosen = index;
        break;
      }
    }
  }
  result.action = actionOf(rootMoves.squares[chosen]!);
  return result;
}
