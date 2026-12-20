import {
  GOLD,
  KING,
  KNIGHT,
  NORTH,
  PAWN,
  PROMOTED,
  SILVER,
  kindOf,
  rank,
  sideOf,
  rays,
} from "./geometry.ts";
import type { SearchPosition } from "./position.ts";
import { addWork } from "../work.ts";

export const values = [
  0, 0, 950, 800, 550, 500, 350, 300, 100, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1250, 1050, 550, 550, 550,
  550, 550,
];
export const handValue = (kind: number) => Math.round(values[kind]! * 1.1);
export const boardValue = Array.from({ length: 64 }, (_, piece) =>
  Int16Array.from({ length: 81 }, (_value, square) => {
    const kind = kindOf(piece);
    if (kind === 0 || kind === KING) return 0;
    const advance = 8 - rank(square, sideOf(piece));
    const file = square % 9;
    const central = 4 - Math.abs(file - 4);
    const position =
      (piece & PROMOTED) !== 0
        ? 0
        : kind === PAWN
          ? advance * 6 + central * 2
          : kind === SILVER || kind === KNIGHT
            ? advance * 7 + central * 4
            : central * 3;
    return (piece & NORTH ? -1 : 1) * (values[piece & 31]! + position);
  }),
);
export const WIN = 100_000;

function kingSafety(position: SearchPosition, side: number): number {
  const king = position.kings[side]!;
  if (king < 0) return 0;
  let score = 0;
  for (const ray of rays[king]!) {
    const square = ray[0];
    if (square === undefined) continue;
    const piece = position.board[square]!;
    if (piece && sideOf(piece) === side && (kindOf(piece) === GOLD || kindOf(piece) === SILVER)) {
      score += 16;
    }
    if (position.attacked(square, side ^ 1)) score -= 13;
  }
  return score;
}

export function evaluate(position: SearchPosition): number {
  addWork(1);
  const score = position.material + kingSafety(position, 0) - kingSafety(position, 1);
  return position.turn === 0 ? score : -score;
}
