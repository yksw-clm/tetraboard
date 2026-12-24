import type { Seat } from "@tetraboard/game-core";
import { SIZE } from "../board.ts";
import type { FourReversiView } from "../game.ts";
import { seats } from "../turn.ts";
import { squareWeights } from "./choose.ts";
import { chooseDeepWithWork, type DeepChoice } from "./deep.ts";
import { defaultDeepWeights } from "./fast/evaluate.ts";
import { boardSize, FastPosition, FastWork, fastWorkLimit, isSoloWin } from "./fast/position.ts";

export type MctsSearchConfig = {
  readonly shape: "mcts";
  readonly iterations: number;
  readonly work: number;
  readonly nodes: number;
  readonly exploration: number;
  readonly rankRewards: readonly [number, number, number, number];
  readonly playout: "uniform" | "weighted";
  readonly playoutTemperature: number;
  readonly endgameEmpty: number;
};

export type MctsChoice = DeepChoice & { iterations: number; nodes: number };

export function createMctsScratch(capacity: number) {
  return {
    visits: new Uint32Array(capacity),
    rewards: new Float64Array(capacity * seats.length),
    firstChild: new Uint32Array(capacity),
    childCount: new Uint8Array(capacity),
    squares: new Uint8Array(capacity),
    turns: new Int8Array(capacity).fill(-1),
    path: new Uint32Array(boardSize + 1),
    moves: new Uint8Array(boardSize),
    squareWeights: new Float64Array(boardSize),
    result: new Float64Array(seats.length),
  };
}

// 展開した子は合法手の順に連続して並べる。訪問 0 の子を先に読む。
function selectChild(
  tree: ReturnType<typeof createMctsScratch>,
  parent: number,
  exploration: number,
) {
  const { visits, rewards, turns, firstChild, childCount } = tree;
  const start = firstChild[parent]!;
  const end = start + childCount[parent]!;
  const seat = turns[parent]!;
  const explorationScale = exploration * Math.sqrt(Math.log(visits[parent]!));
  let best = start;
  let bestValue = -Infinity;
  for (let child = start; child < end; child++) {
    const visitsToChild = visits[child]!;
    if (visitsToChild === 0) return child;
    const value =
      rewards[child * seats.length + seat]! / visitsToChild +
      explorationScale / Math.sqrt(visitsToChild);
    if (value > bestValue) {
      best = child;
      bestValue = value;
    }
  }
  return best;
}

function playoutMove(
  moves: Uint8Array,
  count: number,
  weights: Float64Array,
  weighted: boolean,
  random: () => number,
): number {
  if (count === 1) return moves[0]!;
  if (!weighted) return moves[Math.floor(random() * count)]!;
  let sum = 0;
  for (let index = 0; index < count; index++) sum += weights[moves[index]!]!;
  let remaining = random() * sum;
  for (let index = 0; index < count; index++) {
    const square = moves[index]!;
    remaining -= weights[square]!;
    if (remaining <= 0) return square;
  }
  return moves[count - 1]!;
}

function rewardOutcome(
  position: FastPosition,
  rankRewards: MctsSearchConfig["rankRewards"],
  rewards: Float64Array,
) {
  for (const seat of seats) {
    if (!position.active[seat]) {
      rewards[seat] = 0;
      continue;
    }
    const first = position.rank(seat) - 1;
    let tied = 0;
    for (const other of seats)
      if (position.active[other] && position.counts[other] === position.counts[seat]) tied++;
    let total = 0;
    for (let index = first; index < first + tied; index++) total += rankRewards[index]!;
    rewards[seat] = total / tied;
  }
}

export function chooseMctsWithWork(
  view: FourReversiView,
  root: Seat,
  config: MctsSearchConfig,
  random: () => number,
): MctsChoice {
  const result: MctsChoice = {
    action: null,
    work: 0,
    depth: 0,
    endgame: "not_attempted",
    shortcut: null,
    mismatch: false,
    iterations: 0,
    nodes: 0,
  };
  if (view.end !== null || view.turn !== root || view.legalMoves.length === 0) return result;
  result.action = { type: "place", ...view.legalMoves[0]! };
  if (view.legalMoves.length === 1) return { ...result, shortcut: "forced" };

  const position = FastPosition.fromView(view, new FastWork(config.work));
  if (!position) return { ...result, action: null, mismatch: true };
  if (config.endgameEmpty > 0 && position.empty <= config.endgameEmpty) {
    const choice = chooseDeepWithWork(
      view,
      root,
      {
        shape: "deep",
        strategy: "paranoid",
        weights: { ...defaultDeepWeights, rankValues: config.rankRewards },
        depth: 4,
        rootWidth: 16,
        width: 8,
        work: config.work,
        endgameEmpty: config.endgameEmpty,
        margin: 0,
        temperature: 1,
      },
      random,
    );
    return { ...result, ...choice };
  }

  const tree = createMctsScratch(config.nodes);
  const { visits, rewards, firstChild, childCount, squares, turns, path, moves } = tree;
  const weighted = config.playout === "weighted";
  if (weighted) {
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++)
        tree.squareWeights[y * SIZE + x] = Math.exp(
          squareWeights[y]![x]! / config.playoutTemperature,
        );
    }
  }

  let nodes = 1;
  function expand(parent: number, count: number) {
    firstChild[parent] = nodes;
    childCount[parent] = count;
    for (let index = 0; index < count; index++) squares[nodes++] = moves[index]!;
  }

  try {
    const count = position.legalMoves(moves);
    if (
      count !== view.legalMoves.length ||
      view.legalMoves.some(({ x, y }, index) => y * SIZE + x !== moves[index])
    )
      return { ...result, action: null, mismatch: true, work: position.work.used };

    for (let index = 0; index < count; index++) {
      const square = moves[index]!;
      position.play(square);
      const wins = isSoloWin(position, root);
      position.undo();
      if (wins) {
        return {
          ...result,
          action: { type: "place", ...view.legalMoves[index]! },
          work: position.work.used,
          shortcut: "immediate_win",
        };
      }
    }

    if (nodes + count <= config.nodes) {
      turns[0] = root;
      expand(0, count);
      trials: for (
        ;
        result.iterations < config.iterations && nodes < config.nodes;
        result.iterations++
      ) {
        let placed = 0;
        let node = 0;
        let pathLength = 1;
        let playoutCount = 0;
        try {
          while (position.turn !== null) {
            if (childCount[node] === 0) {
              const children = position.legalMoves(moves);
              if (nodes + children > config.nodes) break trials;
              expand(node, children);
            }
            node = selectChild(tree, node, config.exploration);
            const unvisited = visits[node] === 0;
            playoutCount = position.play(squares[node]!, unvisited ? moves : undefined);
            placed++;
            path[pathLength++] = node;
            turns[node] = position.turn ?? -1;
            if (unvisited) break;
          }
          // 棋譜を最後まで得た試行だけを木に反映する。
          while (position.turn !== null) {
            const square = playoutMove(moves, playoutCount, tree.squareWeights, weighted, random);
            playoutCount = position.play(square, moves);
            placed++;
          }
          rewardOutcome(position, config.rankRewards, tree.result);
          for (let index = 0; index < pathLength; index++) {
            const visited = path[index]!;
            visits[visited]!++;
            for (const seat of seats) rewards[visited * seats.length + seat]! += tree.result[seat]!;
          }
        } finally {
          while (placed > 0) {
            position.undo();
            placed--;
          }
        }
      }
    }
  } catch (error) {
    if (error !== fastWorkLimit) throw error;
  }

  const start = firstChild[0]!;
  let best = start;
  for (let node = start + 1; node < start + childCount[0]!; node++) {
    if (
      visits[node]! > visits[best]! ||
      (visits[node] === visits[best] &&
        rewards[node * seats.length + root]! > rewards[best * seats.length + root]!)
    )
      best = node;
  }
  if (start > 0) {
    const square = squares[best]!;
    result.action = { type: "place", x: square % SIZE, y: Math.floor(square / SIZE) };
  }
  return { ...result, work: position.work.used, nodes };
}
