import { handPieceKinds, type PieceKind } from "../engine/types.ts";

export const kinds = ["king", ...handPieceKinds] satisfies PieceKind[];
export const KING = 1;
export const ROOK = 2;
export const BISHOP = 3;
export const GOLD = 4;
export const SILVER = 5;
export const KNIGHT = 6;
export const LANCE = 7;
export const PAWN = 8;
export const PROMOTED = 16;
export const NORTH = 32;
export const kindOf = (piece: number) => piece & 15;
export const sideOf = (piece: number) => piece >> 5;
export const rank = (square: number, side: number) =>
  side === 0 ? Math.floor(square / 9) : 8 - Math.floor(square / 9);
export const deadEnd = (kind: number, row: number) =>
  kind === PAWN || kind === LANCE ? row === 0 : kind === KNIGHT && row < 2;

// 南向きの駒から見た順。北の駒は方向を 4 つずらす。
const directions = [
  [0, -1],
  [1, -1],
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [-1, -1],
] as const;
const squares = Array.from({ length: 81 }, (_, index) => index);
export const rays = squares.map((square) =>
  directions.map(([dx, dy]) => {
    const ray = [];
    for (
      let x = (square % 9) + dx, y = Math.floor(square / 9) + dy;
      x >= 0 && x < 9 && y >= 0 && y < 9;
      x += dx, y += dy
    ) {
      ray.push(y * 9 + x);
    }
    return ray;
  }),
);
export const jumps = [0, 1].map((side) =>
  squares.map((square) => {
    const y = Math.floor(square / 9) + (side === 0 ? -2 : 2);
    if (y < 0 || y > 8) return [];
    const file = square % 9;
    return [-1, 1].filter((dx) => file + dx >= 0 && file + dx < 9).map((dx) => y * 9 + file + dx);
  }),
);

export const steps = new Uint8Array(64);
export const slides = new Uint8Array(64);
for (const side of [0, 1]) {
  const rotate = (mask: number) => (side === 0 ? mask : ((mask << 4) | (mask >> 4)) & 255);
  const offset = side * NORTH;
  const goldSteps = rotate(0b11010111);
  steps[offset + KING] = 255;
  steps[offset + GOLD] = goldSteps;
  steps[offset + SILVER] = rotate(0b10101011);
  steps[offset + PAWN] = rotate(1);
  slides[offset + ROOK] = slides[offset + PROMOTED + ROOK] = 0b01010101;
  slides[offset + BISHOP] = slides[offset + PROMOTED + BISHOP] = 0b10101010;
  slides[offset + LANCE] = rotate(1);
  steps[offset + PROMOTED + ROOK] = 0b10101010;
  steps[offset + PROMOTED + BISHOP] = 0b01010101;
  for (const kind of [SILVER, KNIGHT, LANCE, PAWN]) steps[offset + PROMOTED + kind] = goldSteps;
}

// 空の盤で対象に利く駒。実際の遮蔽は探索用の盤で確認する。
export const directChecks = [0, 1].map((side) =>
  rays.map((lines, target) => {
    const masks = new Uint32Array(81);
    for (const [direction, ray] of lines.entries()) {
      const directionBit = 1 << ((direction + 4) & 7);
      for (let code = 1; code <= PROMOTED + PAWN; code++) {
        const piece = side * NORTH + code;
        if (steps[piece]! & directionBit && ray.length) masks[ray[0]!]! |= 1 << code;
        if (slides[piece]! & directionBit) {
          for (const square of ray) masks[square]! |= 1 << code;
        }
      }
    }
    for (const square of jumps[side ^ 1]![target]!) masks[square]! |= 1 << KNIGHT;
    return masks;
  }),
);
