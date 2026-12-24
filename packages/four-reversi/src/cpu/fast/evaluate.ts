import type { Seat } from "@tetraboard/game-core";
import { SIZE } from "../../board.ts";
import { seats } from "../../turn.ts";
import { WIN } from "../evaluate.ts";
import { boardSize, neighbors, type FastPosition } from "./position.ts";

export type DeepWeights = {
  readonly stoneEarly: number;
  readonly stoneMiddle: number;
  readonly stoneLate: number;
  readonly mobility: number;
  readonly corner: number;
  readonly edge: number;
  readonly xSquare: number;
  readonly cSquare: number;
  readonly frontier: number;
  readonly stable: number;
  readonly parity: number;
  readonly meanWeight: number;
  readonly maxWeight: number;
  readonly rankValues: readonly [number, number, number, number];
  readonly stoneDifference: number;
};

export const defaultDeepWeights = {
  stoneEarly: 1,
  stoneMiddle: 3,
  stoneLate: 8,
  mobility: 6,
  corner: 60,
  edge: 15,
  xSquare: -30,
  cSquare: -10,
  frontier: -3,
  stable: 10,
  parity: 8,
  meanWeight: 0.5,
  maxWeight: 0.5,
  rankValues: [1, 0.3, -0.3, -1],
  stoneDifference: 10,
} as const satisfies DeepWeights;

const corners = [
  [0, 1, SIZE],
  [SIZE - 1, -1, SIZE],
  [boardSize - SIZE, 1, -SIZE],
  [boardSize - 1, -1, -SIZE],
] as const;

export function createDeepScratch() {
  return { scores: new Float64Array(4), stable: new Uint8Array(boardSize) };
}

export function createDeepEvaluator(root: Seat, weights: DeepWeights) {
  const { scores, stable } = createDeepScratch();
  function terminal(position: FastPosition): number {
    const own = position.counts[root]!;
    const firstRank = position.rank(root);
    let tied = 1;
    let highest = -Infinity;
    for (const seat of seats) {
      if (seat === root || !position.active[seat]) continue;
      const count = position.counts[seat]!;
      if (count === own) tied++;
      highest = Math.max(highest, count);
    }
    let rankScore = 0;
    for (let index = firstRank - 1; index < firstRank - 1 + tied; index++)
      rankScore += weights.rankValues[index]!;
    return (
      (WIN * rankScore) / tied +
      weights.stoneDifference * (own - (highest === -Infinity ? 0 : highest))
    );
  }

  return (position: FastPosition, ended = position.turn === null): number => {
    position.work.add(4);
    if (ended) return terminal(position);
    const { board, empty, active, counts } = position;
    const filled = boardSize - empty;
    const stoneWeight =
      filled <= 24 ? weights.stoneEarly : filled <= 48 ? weights.stoneMiddle : weights.stoneLate;
    for (const seat of seats) {
      scores[seat] = active[seat]
        ? counts[seat]! * stoneWeight + weights.mobility * position.mobility(seat)
        : 0;
    }
    stable.fill(0);
    for (const [corner, horizontal, vertical] of corners) {
      const owner = board[corner]!;
      if (owner < 0) {
        const x = board[corner + horizontal + vertical]!;
        const h = board[corner + horizontal]!;
        const v = board[corner + vertical]!;
        if (x >= 0) scores[x]! += weights.xSquare;
        if (h >= 0) scores[h]! += weights.cSquare;
        if (v >= 0) scores[v]! += weights.cSquare;
        continue;
      }
      scores[owner]! += weights.corner;
      stable[corner] = 1;
      for (let step = 1; step < SIZE && board[corner + step * horizontal] === owner; step++) {
        stable[corner + step * horizontal] = 1;
        scores[owner]! += weights.edge;
      }
      for (let step = 1; step < SIZE && board[corner + step * vertical] === owner; step++) {
        stable[corner + step * vertical] = 1;
        scores[owner]! += weights.edge;
      }
    }
    for (let cell = 0; cell < boardSize; cell++) {
      const owner = board[cell]!;
      if (owner < 0) continue;
      if (stable[cell]) scores[owner]! += weights.stable;
      for (let direction = 0; direction < 8; direction++) {
        const adjacent = neighbors[cell * 8 + direction]!;
        if (adjacent >= 0 && board[adjacent] === -1) {
          scores[owner]! += weights.frontier;
          break;
        }
      }
    }
    // パスがないと仮定し、色の順から最後に打つ席を見積もる。
    if (empty % 2 === 1 && position.turn !== null) {
      let index = position.order.indexOf(position.turn);
      for (
        let left = (empty - 1) % active.reduce((sum, value) => sum + value, 0);
        left > 0;
        left--
      ) {
        do index = (index + 1) % seats.length;
        while (!active[position.order[index]!]);
      }
      scores[position.order[index]!]! += weights.parity;
    }
    let sum = 0;
    let count = 0;
    let max = -Infinity;
    for (const seat of seats) {
      if (seat === root || !active[seat]) continue;
      const score = scores[seat]!;
      sum += score;
      count++;
      max = Math.max(max, score);
    }
    return (
      scores[root]! - (count ? weights.meanWeight * (sum / count) + weights.maxWeight * max : 0)
    );
  };
}
