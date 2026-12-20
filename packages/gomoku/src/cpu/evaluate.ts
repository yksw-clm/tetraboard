import type { Seat } from "@tetraboard/game-core";
import type { Position } from "./position.ts";

export const WIN = 1_000_000;

export function evaluate(position: Position, seat: Seat): number {
  const own = position.winningCounts[seat]!;
  const other = position.winningCounts[1 - seat]!;
  return (
    position.score * (1 - 2 * seat) +
    (own > 1 ? 1000 : 0) -
    (other > 1 ? 1000 : 0) +
    (own > 0 ? 2000 : 0)
  );
}
