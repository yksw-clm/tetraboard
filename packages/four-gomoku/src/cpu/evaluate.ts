import type { Seat } from "@tetraboard/game-core";
import type { Position } from "./position.ts";

export const WIN = 1_000_000;
const rankPoints = [0, WIN, WIN / 4, -WIN / 4, -WIN];
const ongoingLimit = WIN / 8;
const turnWeights = [1, 0.32, 0.12, 0.06] as const;
const forkBonus = 1_000;
const immediateBonus = 2_000;

// 窓の得点に、別々の点で完成できる四を足す。相手が一手で塞げるのは一か所だけ。
function shape(position: Position, side: number): number {
  const threats = position.winningCounts[side]!;
  return position.scores[side]! + (threats > 1 ? forkBonus : 0);
}

export function evaluate(position: Position, seat: Seat): number {
  const { state, sides } = position;
  const side = sides[seat]!;
  if (position.doubles) {
    if (state.reason) return state.winner === null ? 0 : state.winner === side ? WIN : -WIN;
    const tempo =
      position.winningCounts[sides[state.turn!]!]! > 0
        ? sides[state.turn!] === side
          ? immediateBonus
          : -immediateBonus
        : 0;
    return shape(position, side) - shape(position, 1 - side) + tempo;
  }

  const rank = state.ranks[seat]!;
  if (rank !== 0) return rankPoints[rank]!;
  const { order } = state;
  const start = order.indexOf(seat);
  const hasNextWin = position.winningCounts[state.turn!]! > 0;
  let score = shape(position, side) + (hasNextWin && state.turn === seat ? immediateBonus : 0);
  for (let distance = 1; distance < order.length; distance++) {
    const other = order[(start + distance) % order.length]!;
    const value =
      shape(position, other) + (hasNextWin && state.turn === other ? immediateBonus : 0);
    score -= turnWeights[distance]! * value;
  }
  return Math.max(-ongoingLimit, Math.min(ongoingLimit, score));
}
