import {
  BISHOP,
  GOLD,
  KING,
  KNIGHT,
  LANCE,
  NORTH,
  PAWN,
  PROMOTED,
  ROOK,
  SILVER,
  rays,
} from "../cpu/geometry.ts";
import type { SearchPosition } from "../cpu/position.ts";
import { addWork } from "../work.ts";

// 重みの並び。どれも先手（south）から見た値で、後手の駒は盤を 180 度回して同じ重みを引く。
// 左右は折り返す（筋 1〜4 と 6〜9 を同じに扱う）。
const TYPES = 13;
const HALF = 45;
const RELATIVE = 9 * 17;
export const PST = 0;
export const KING_PST = PST + TYPES * HALF;
export const KP_OWN = KING_PST + HALF;
export const KP_ENEMY = KP_OWN + TYPES * RELATIVE;
export const HAND = KP_ENEMY + TYPES * RELATIVE;
// 玉の 8 近傍: 自分の金銀の数、相手が利いている升の数（数ごとに重み）。
export const GUARDS = HAND + 45;
export const ATTACKED = GUARDS + 9;
const handCaps = [0, 0, 2, 2, 4, 4, 4, 4, 18];
const handOffsets = new Int32Array(9);
{
  let offset = HAND;
  for (let kind = ROOK; kind <= PAWN; kind++) {
    handOffsets[kind] = offset;
    offset += handCaps[kind]! + 1;
  }
}
export const WEIGHT_COUNT = ATTACKED + 9;

/** 駒の種類（成りを含み、先後を除く）から重みの種類の番号。玉と空きは -1。 */
const typeOf = new Int8Array(32).fill(-1);
[ROOK, BISHOP, GOLD, SILVER, KNIGHT, LANCE, PAWN].forEach((kind, index) => (typeOf[kind] = index));
[ROOK, BISHOP, SILVER, KNIGHT, LANCE, PAWN].forEach(
  (kind, index) => (typeOf[PROMOTED | kind] = 7 + index),
);

const half = (relative: number) => {
  const file = relative % 9;
  return Math.floor(relative / 9) * 5 + (file <= 4 ? file : 8 - file);
};
const halfOf = Int16Array.from({ length: 81 }, (_, square) => half(square));
const relation = (piece: number, king: number) =>
  Math.abs((piece % 9) - (king % 9)) * 17 + Math.floor(piece / 9) - Math.floor(king / 9) + 8;

/**
 * 局面の特徴を書き出す。index は重みの番号、sign は先手の特徴なら 1、後手なら -1。
 * 返り値は特徴の数。
 */
export function features(position: SearchPosition, index: Int32Array, sign: Int8Array): number {
  let count = 0;
  const board = position.board;
  const kings = [position.kings[0]!, 80 - position.kings[1]!];
  for (let square = 0; square < 81; square++) {
    const piece = board[square]!;
    if (!piece) continue;
    const side = piece & NORTH ? 1 : 0;
    const relative = side ? 80 - square : square;
    const s = side ? -1 : 1;
    const type = typeOf[piece & 31]!;
    if ((piece & 15) === KING) {
      index[count] = KING_PST + halfOf[relative]!;
      sign[count++] = s;
      continue;
    }
    index[count] = PST + type * HALF + halfOf[relative]!;
    sign[count++] = s;
    index[count] = KP_OWN + type * RELATIVE + relation(relative, kings[side]!);
    sign[count++] = s;
    // 相手の玉は、駒の持ち主の向きに回してから比べる。
    index[count] = KP_ENEMY + type * RELATIVE + relation(relative, 80 - kings[side ^ 1]!);
    sign[count++] = s;
  }
  for (let side = 0; side < 2; side++) {
    const king = position.kings[side]!;
    let guards = 0;
    let attacked = 0;
    for (const ray of rays[king]!) {
      const square = ray[0];
      if (square === undefined) continue;
      const piece = board[square]!;
      if (
        piece &&
        (piece & NORTH ? 1 : 0) === side &&
        ((piece & 15) === GOLD || (piece & 31) === SILVER)
      )
        guards++;
      if (position.attacked(square, side ^ 1)) attacked++;
    }
    index[count] = GUARDS + guards;
    sign[count++] = side ? -1 : 1;
    index[count] = ATTACKED + attacked;
    sign[count++] = side ? -1 : 1;
    for (let kind = ROOK; kind <= PAWN; kind++) {
      const held = Math.min(position.hands[side * NORTH + kind]!, handCaps[kind]!);
      index[count] = handOffsets[kind]! + held;
      sign[count++] = side ? -1 : 1;
    }
  }
  return count;
}

const scratchIndex = new Int32Array(256);
const scratchSign = new Int8Array(256);

/** 重みで評価する。手番の側から見た点。 */
export function evaluateWith(weights: Int16Array, position: SearchPosition): number {
  addWork(1);
  const count = features(position, scratchIndex, scratchSign);
  let score = 0;
  for (let i = 0; i < count; i++) score += weights[scratchIndex[i]!]! * scratchSign[i]!;
  return position.turn === 0 ? score : -score;
}

/** 今の Lv の評価（駒の価値と前進）に近い、合わせる前の重み。 */
export function initialWeights(): Float64Array {
  const values = [0, 0, 950, 800, 550, 500, 350, 300, 100];
  const promoted = [0, 0, 1250, 1050, 0, 550, 550, 550, 550];
  const weights = new Float64Array(WEIGHT_COUNT);
  for (let code = 0; code < 32; code++) {
    const type = typeOf[code]!;
    if (type < 0) continue;
    const kind = code & 15;
    for (let relative = 0; relative < 81; relative++) {
      const advance = 8 - Math.floor(relative / 9);
      const central = 4 - Math.abs((relative % 9) - 4);
      const positional =
        code & PROMOTED
          ? 0
          : kind === PAWN
            ? advance * 6 + central * 2
            : kind === SILVER || kind === KNIGHT
              ? advance * 7 + central * 4
              : central * 3;
      weights[PST + type * HALF + halfOf[relative]!] =
        (code & PROMOTED ? promoted[kind]! : values[kind]!) + positional;
    }
  }
  for (let kind = ROOK; kind <= PAWN; kind++) {
    for (let held = 0; held <= handCaps[kind]!; held++) {
      weights[handOffsets[kind]! + held] = Math.round(values[kind]! * 1.1) * held;
    }
  }
  for (let n = 0; n <= 8; n++) {
    weights[GUARDS + n] = 16 * n;
    weights[ATTACKED + n] = -13 * n;
  }
  return weights;
}
