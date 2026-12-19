import type { Seat } from "@tetraboard/game-core";
import { placeStone, type Board, type Square } from "../board.ts";
import type { FourReversiView } from "../game.ts";
import {
  activeSeats,
  nextSeat,
  resolveTurn,
  teamForColor,
  type Color,
  type ResolvedTurn,
} from "../turn.ts";
import { addWork } from "../work.ts";

export type Position = ResolvedTurn & {
  readonly board: Board;
  readonly empty: number;
  readonly colors: readonly Color[];
  readonly teams: readonly number[];
  readonly active: readonly Seat[];
  readonly mode: FourReversiView["mode"];
};

export function fromView(view: FourReversiView): Position | null {
  if (view.end !== null || view.colors === null || view.turn === null) return null;
  return {
    board: view.board,
    empty: view.board.filter((cell) => cell === null).length,
    colors: view.colors,
    teams: view.colors.map((color) => teamForColor[color]),
    active: activeSeats(view),
    mode: view.mode,
    turn: view.turn,
    moves: view.legalMoves,
    passed: view.passed,
    reason: null,
  };
}

export function advance(position: Position, square: Square): Position {
  const { board, colors, turn, active, empty } = position;
  if (turn === null) throw new Error("終局後は着手できません");
  addWork(5);
  const placed = placeStone(board, turn, square, active);
  if (!placed.ok) throw new Error(`CPU の着手が規則に合いません（${placed.reason}）`);
  const next = resolveTurn(placed.board, colors, active, nextSeat(colors, turn, active));
  return { ...position, ...next, board: placed.board, empty: empty - 1 };
}
