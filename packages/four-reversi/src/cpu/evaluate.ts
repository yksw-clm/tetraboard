import { countStones, legalMoves, neighbors, SIZE } from "../board.ts";
import { seats } from "../turn.ts";
import { addWork } from "../work.ts";
import type { Position } from "./position.ts";

const corners = [
  [0, 0, 1, 1],
  [7, 0, -1, 1],
  [0, 7, 1, -1],
  [7, 7, -1, -1],
] as const;

export const WIN = 100_000;

function features(position: Position, counts: readonly number[]): number[] {
  const { board, active, turn, moves, passed } = position;
  const filled = SIZE * SIZE - position.empty;
  const stoneWeight = filled <= 24 ? 1 : filled <= 48 ? 3 : 8;
  const scores = counts.map((count) => count * stoneWeight);
  for (const seat of active) {
    const mobility =
      seat === turn
        ? moves.length
        : passed.includes(seat)
          ? 0
          : legalMoves(board, seat, active).length;
    scores[seat] = scores[seat]! + 6 * mobility;
  }
  const at = (x: number, y: number) => board[y * SIZE + x]!;
  const penalize = (x: number, y: number, amount: number) => {
    const owner = at(x, y);
    if (owner !== null) scores[owner] = scores[owner]! - amount;
  };
  for (const [x, y, dx, dy] of corners) {
    const owner = at(x, y);
    if (owner === null) {
      penalize(x + dx, y + dy, 30);
      penalize(x + dx, y, 10);
      penalize(x, y + dy, 10);
      continue;
    }
    scores[owner] = scores[owner]! + 60;
    for (let step = 1; step < SIZE && at(x + step * dx, y) === owner; step++)
      scores[owner] = scores[owner]! + 15;
    for (let step = 1; step < SIZE && at(x, y + step * dy) === owner; step++)
      scores[owner] = scores[owner]! + 15;
  }
  for (const [index, owner] of board.entries()) {
    if (owner !== null && neighbors[index]!.some((neighbor) => board[neighbor] === null))
      scores[owner] = scores[owner]! - 3;
  }
  return scores;
}

export function evaluate(position: Position): number[] {
  addWork(5);
  const { active, teams, mode, turn } = position;
  const terminal = turn === null;
  const counts = countStones(position.board);
  const scores = terminal ? counts : features(position, counts);
  if (mode === "doubles") {
    const totals = [0, 0];
    for (const seat of active) {
      const team = teams[seat]!;
      totals[team] = totals[team]! + scores[seat]!;
    }
    const diff = totals[0]! - totals[1]!;
    const value = terminal ? Math.sign(diff) * WIN + diff * 10 : diff;
    return teams.map((team) => (team === 0 ? value : -value));
  }

  return seats.map((seat) => {
    if (!active.includes(seat)) return -2 * WIN;
    const own = scores[seat]!;
    const others = active.filter((other) => other !== seat).map((other) => scores[other]!);
    const highest = Math.max(...others);
    if (terminal) {
      const ahead = others.filter((score) => score > own).length;
      const tied = others.filter((score) => score === own).length;
      const rankScore = ahead === 0 ? WIN / (1 + tied) : -0.5 * WIN * ahead;
      return rankScore + 10 * (own - highest);
    }
    const mean = others.reduce((sum, value) => sum + value, 0) / others.length;
    return own - 0.5 * mean - 0.5 * highest;
  });
}
