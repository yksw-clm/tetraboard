import type { Seat } from "@tetraboard/game-core";
import { isFull, legalMoves, type Board, type Square } from "./board.ts";
import type { FourReversiState } from "./game.ts";

export const colors = ["black", "white", "red", "blue"] as const;
export const seats = [0, 1, 2, 3] as const;
export const teamForColor = { black: 0, white: 1, red: 0, blue: 1 } as const;
export type Color = (typeof colors)[number];

export const activeSeats = ({
  eliminated,
}: Pick<FourReversiState, "eliminated">): readonly Seat[] =>
  seats.filter((seat) => !eliminated.some((entry) => entry.seat === seat));

export function nextSeat(assigned: readonly Color[], current: Seat, active: readonly Seat[]): Seat {
  const start = colors.indexOf(assigned[current]!);
  for (let step = 1; step <= seats.length; step++) {
    const seat = assigned.indexOf(colors[(start + step) % seats.length]!);
    if (active.includes(seat)) return seat;
  }
  throw new Error("継続中の席がありません");
}

export type ResolvedTurn =
  | { turn: Seat; reason: null; passed: readonly Seat[]; moves: readonly Square[] }
  | {
      turn: null;
      reason: "board_full" | "all_passed";
      passed: readonly Seat[];
      moves: readonly [];
    };

/** 次の手番候補から、自動パスを飛ばした手番か終局まで進める。 */
export function resolveTurn(
  board: Board,
  assigned: readonly Color[],
  active: readonly Seat[],
  first: Seat,
  alreadyPassed = 0,
): ResolvedTurn {
  if (isFull(board)) return { turn: null, reason: "board_full", passed: [], moves: [] };
  const passed: Seat[] = [];
  let turn = first;
  while (alreadyPassed + passed.length < active.length) {
    const moves = legalMoves(board, turn, active);
    if (moves.length > 0) return { turn, reason: null, passed, moves };
    passed.push(turn);
    turn = nextSeat(assigned, turn, active);
  }
  return { turn: null, reason: "all_passed", passed, moves: [] };
}
