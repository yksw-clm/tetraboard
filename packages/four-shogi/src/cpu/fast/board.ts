import { attacksSquare, forwardForSide, inPromotionZone, isFinalRank } from "../../engine/board.ts";
import {
  handPieceKinds,
  sides,
  type Cell,
  type FourShogiState,
  type Piece,
  type Position,
} from "../../engine/types.ts";
import { pieceValue } from "../evaluate.ts";

export const squares: readonly Position[] = Array.from({ length: 81 }, (_, i) => ({
  x: i % 9,
  y: Math.floor(i / 9),
}));
export const indexOf = ({ x, y }: Position) => y * 9 + x;
export const neighbors = squares.map(({ x, y }, from) =>
  squares.flatMap((to, i) =>
    i !== from && Math.abs(x - to.x) <= 1 && Math.abs(y - to.y) <= 1 ? [i] : [],
  ),
);
export const promotion = sides.map((side) =>
  squares.map((square) => inPromotionZone(side, square)),
);
export const finalRank = sides.map((side) => squares.map((square) => isFinalRank(side, square)));
export const ahead = sides.map((side) => {
  const { x: dx, y: dy } = forwardForSide(side);
  return squares.map(({ x, y }) =>
    x + dx < 0 || x + dx > 8 || y + dy < 0 || y + dy > 8 ? -1 : indexOf({ x: x + dx, y: y + dy }),
  );
});
export const pawnFile = sides.map((_, side) => squares.map(({ x, y }) => (side % 2 === 0 ? x : y)));

const orthogonal = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;
const rays = squares.map(({ x, y }) =>
  orthogonal.map(([dx, dy]) => {
    const ray: number[] = [];
    for (let nx = x + dx, ny = y + dy; nx >= 0 && nx < 9 && ny >= 0 && ny < 9; nx += dx, ny += dy)
      ray.push(ny * 9 + nx);
    return ray;
  }),
);
const between = squares.map(() => new Map<number, readonly number[]>());
for (const [from, lines] of rays.entries())
  for (const line of lines)
    for (const [i, to] of line.entries()) between[from]!.set(to, line.slice(0, i));

const empty: Cell[][] = Array.from({ length: 9 }, () => Array<Cell>(9).fill(null));
const kinds = ["king", ...handPieceKinds] as const;
const patterns = sides.flatMap((side) =>
  kinds.flatMap((kind) => [false, true].map((promoted) => ({ side, kind, promoted, id: 0 }))),
);
const movement = patterns.map((piece) =>
  squares.map((from) => {
    const steps = neighbors[indexOf(from)]!.filter(
      (to) => !between[indexOf(from)]!.has(to) || piece.kind !== "rook",
    ).filter((to) => attacksSquare(empty, piece, from, squares[to]!));
    return { steps, mask: Uint8Array.from(squares, (_, to) => Number(steps.includes(to))) };
  }),
);

export type FastPiece = Piece & {
  readonly owner: number;
  readonly pattern: number;
  readonly value: number;
};
export type FlatBoard = (FastPiece | null)[];
export function fastPiece(piece: Piece): FastPiece {
  const owner = sides.indexOf(piece.side);
  const pattern = (owner * kinds.length + kinds.indexOf(piece.kind)) * 2 + Number(piece.promoted);
  return { ...piece, owner, pattern, value: pieceValue(piece) };
}

export function hits(board: FlatBoard, piece: FastPiece, from: number, to: number): boolean {
  if (movement[piece.pattern]![from]!.mask[to]) return true;
  if (piece.kind !== "rook") return false;
  const path = between[from]!.get(to);
  if (!path) return false;
  for (const square of path) if (board[square]) return false;
  return true;
}

export function destinations(board: FlatBoard, piece: FastPiece, from: number): readonly number[] {
  const { steps } = movement[piece.pattern]![from]!;
  if (piece.kind !== "rook") return steps;
  const targets = [...steps];
  for (const ray of rays[from]!) {
    for (const to of ray) {
      targets.push(to);
      if (board[to]) break;
    }
  }
  return targets;
}

export function checked(board: FlatBoard, king: number, enemies: number): boolean {
  if (king < 0 || enemies === 0) return false;
  for (const from of neighbors[king]!) {
    const piece = board[from];
    if (piece && enemies & (1 << piece.owner) && movement[piece.pattern]![from]!.mask[king])
      return true;
  }
  for (const ray of rays[king]!) {
    for (const from of ray) {
      const piece = board[from];
      if (!piece) continue;
      if (piece.kind === "rook" && enemies & (1 << piece.owner)) return true;
      break;
    }
  }
  return false;
}

const singleEnemies = Array.from({ length: 16 }, (_unused, active) =>
  sides.map((_, side) => active & ~(1 << side)),
);
const doubleEnemies = Array.from({ length: 16 }, (_unused, active) =>
  sides.map((_, side) => active & ~(5 << (side % 2))),
);

export function enemyMasks(mode: FourShogiState["mode"], active: number): readonly number[] {
  return (mode === "singles" ? singleEnemies : doubleEnemies)[active]!;
}
