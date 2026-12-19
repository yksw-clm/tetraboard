// 黒の禁手（三三・四四・長連）の判定。RIF の連珠規則の 9.1〜9.3 に従う（docs/rules/gomoku.md の「禁手」）。
// 旧版と同じ結果を返す。少し変えるだけで過去の棋譜の合法手が変わるので、判定は変えない。

import type { Seat } from "@tetraboard/game-core";
import {
  cellAt,
  DIRECTIONS,
  isOnBoard,
  runThrough,
  squareIndex,
  step,
  type Board,
  type Cell,
  type Square,
} from "./board.ts";

export type ForbiddenReason = "double_three" | "double_four" | "overline";

const stoneKey = (stones: readonly Square[]): string => stones.map(squareIndex).join(",");

const isEmpty = (board: Board, square: Square): boolean =>
  isOnBoard(square) && cellAt(board, square) === null;

function hasDoubleFour(board: Board, origin: Square, owns: (cell: Cell) => boolean): boolean {
  const fours = new Set<string>();
  for (const direction of DIRECTIONS) {
    for (let offset = -4; offset <= 0; offset++) {
      const window = Array.from({ length: 5 }, (_, i) => step(origin, direction, offset + i));
      const stones = window.filter((square) => owns(cellAt(board, square)));
      const end = window.find((square) => isEmpty(board, square));
      if (stones.length !== 4 || end === undefined) continue;
      // 同じ四の両端は一つに数え、長連になる完成点は除く。
      if (runThrough(board, end, direction, owns).length !== 5) continue;
      fours.add(stoneKey(stones));
      if (fours.size === 2) return true;
    }
  }
  return false;
}

function lengthsThrough(board: Board, origin: Square, owns: (cell: Cell) => boolean): number[] {
  return DIRECTIONS.map((direction) => runThrough(board, origin, direction, owns).length);
}

export function forbiddenReasons(board: Board, square: Square, black: Seat): ForbiddenReason[] {
  if (!isEmpty(board, square)) return [];

  const cells = [...board];
  const owns = (cell: Cell) => cell === black;
  const cache = new Map<string, ForbiddenReason[]>();

  function extensionsByThree(origin: Square): Map<string, Square[]> {
    const threes = new Map<string, Square[]>();
    for (const direction of DIRECTIONS) {
      for (const offset of [-3, -2, -1, 1, 2, 3]) {
        const extension = step(origin, direction, offset);
        if (!isEmpty(cells, extension)) continue;
        const index = squareIndex(extension);
        cells[index] = black;
        const line = runThrough(cells, origin, direction, owns);
        const first = line[0]!;
        const last = line[line.length - 1]!;
        const ends = [step(first, direction, -1), step(last, direction, 1)];
        // 両端から五連を作れる四だけを対象にし、発展手自身が五連を作る場合は除く。
        if (
          line.length === 4 &&
          line.some((stone) => squareIndex(stone) === index) &&
          ends.every(
            (end) => isEmpty(cells, end) && runThrough(cells, end, direction, owns).length === 5,
          ) &&
          !lengthsThrough(cells, extension, owns).includes(5)
        ) {
          const key = stoneKey(line.filter((stone) => squareIndex(stone) !== index));
          const extensions = threes.get(key) ?? [];
          extensions.push(extension);
          threes.set(key, extensions);
        }
        cells[index] = null;
      }
    }
    return threes;
  }

  function inspect(origin: Square): ForbiddenReason[] {
    const lengths = lengthsThrough(cells, origin, owns);
    if (lengths.includes(5)) return [];

    const key = `${squareIndex(origin)}:${cells.map((cell) => (cell === null ? "." : owns(cell) ? "K" : "W")).join("")}`;
    const cached = cache.get(key);
    if (cached !== undefined) return cached;

    const reasons: ForbiddenReason[] = [];
    if (lengths.some((length) => length >= 6)) reasons.push("overline");
    if (hasDoubleFour(cells, origin, owns)) reasons.push("double_four");

    const threes = extensionsByThree(origin);
    let legalThrees = 0;
    if (threes.size >= 2) {
      for (const extensions of threes.values()) {
        const legal = extensions.some((extension) => {
          const index = squareIndex(extension);
          cells[index] = black;
          // 再帰のたびに石が一つ増えるため、探索は必ず終わる。
          const allowed = inspect(extension).length === 0;
          cells[index] = null;
          return allowed;
        });
        if (legal && ++legalThrees === 2) {
          reasons.push("double_three");
          break;
        }
      }
    }
    cache.set(key, reasons);
    return reasons;
  }

  cells[squareIndex(square)] = black;
  return inspect(square);
}
