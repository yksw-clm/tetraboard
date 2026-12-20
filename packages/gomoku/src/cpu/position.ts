import type { Seat } from "@tetraboard/game-core";
import { DIRECTIONS, SIZE, type Cell } from "../board.ts";
import { forbiddenReasons } from "../forbidden.ts";
import type { GomokuView } from "../game.ts";
import { addWork } from "../work.ts";

export const CELL_COUNT = SIZE * SIZE;
const CENTER = Math.floor(CELL_COUNT / 2);
export const squares = Array.from({ length: CELL_COUNT }, (_, index) => ({
  x: index % SIZE,
  y: Math.floor(index / SIZE),
}));
const onBoard = (x: number, y: number) => x >= 0 && x < SIZE && y >= 0 && y < SIZE;
const indices = squares.map((_, index) => index);
type Window = { before: number; after: number; xor: number };
const windows: Window[] = [];
const containing = indices.map(() => [] as number[]);
const adjacent = indices.map(() => [] as number[]);
const noWindows: readonly number[] = [];
const openFour = indices.map(() => [] as Array<{ cells: number[]; before: number; after: number }>);

for (const [index, { x, y }] of squares.entries()) {
  for (const { x: dx, y: dy } of DIRECTIONS) {
    const at = (offset: number) =>
      onBoard(x + dx * offset, y + dy * offset) ? index + (dx + dy * SIZE) * offset : -1;
    if (at(4) >= 0) {
      const cells = [index, at(1), at(2), at(3), at(4)];
      const before = at(-1);
      const after = at(5);
      const id = windows.length;
      for (const cell of cells) containing[cell]!.push(id);
      if (before >= 0) adjacent[before]!.push(id);
      if (after >= 0) adjacent[after]!.push(id);
      windows.push({ before, after, xor: cells.reduce((xor, cell) => xor ^ cell, 0) });
    }
    // A three must extend to four consecutive stones with two empty ends.
    if (at(-1) >= 0 && at(4) >= 0) {
      const cells = [index, at(1), at(2), at(3)];
      const shape = { cells, before: at(-1), after: at(4) };
      for (const cell of cells) openFour[cell]!.push(shape);
    }
  }
}
const neighbors = squares.map(({ x, y }) => {
  const cells: number[] = [];
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      if ((dx || dy) && onBoard(x + dx, y + dy)) cells.push((y + dy) * SIZE + x + dx);
    }
  }
  return cells;
});

const stone = [1, 8];
const points = new Int16Array(46);
const four = new Int8Array(46).fill(-1);
for (const [seat, bit] of stone.entries()) {
  for (const [count, score] of [0, 2, 18, 130, 900, 0].entries()) points[count * bit] = score;
  four[4 * bit] = seat;
}
const difference = points.map((score, code) => (code < 8 ? score : -score));
const deltas = stone.map((bit, seat) =>
  difference.map((score, code) => ((difference[code + bit] ?? 0) - score) * (1 - 2 * seat)),
);

function hashKeys(seed: number): Int32Array {
  return Int32Array.from({ length: CELL_COUNT * 2 }, () => {
    seed = (seed + 0x9e3779b9) | 0;
    const mixed = Math.imul(seed ^ (seed >>> 16), 0x21f0aaad);
    const next = Math.imul(mixed ^ (mixed >>> 15), 0x735a2d97);
    return next ^ (next >>> 15);
  });
}
const keys = hashKeys(0x29a1e078);
const checkKeys = hashKeys(0xf3c71a23);

export class Position {
  readonly board: Cell[] = Array<Cell>(CELL_COUNT).fill(null);
  readonly winningCounts = new Int16Array(2);
  readonly winningCells = stone.map(() => new Uint8Array(CELL_COUNT));
  private readonly codes = new Uint8Array(windows.length);
  private readonly emptyXor = Uint8Array.from(windows, ({ xor }) => xor);
  private readonly targets = new Int16Array(windows.length).fill(-1);
  private readonly near = new Uint8Array(CELL_COUNT);
  readonly restricted: Seat | null;
  private readonly hashing: boolean;
  empty = CELL_COUNT;
  score = 0;
  hash = 0;
  checkHash = 0;

  constructor(view: Pick<GomokuView, "board" | "black" | "forbiddenRules">, hashing = false) {
    this.restricted = view.forbiddenRules ? view.black : null;
    this.hashing = hashing;
    addWork(CELL_COUNT);
    for (const [index, seat] of view.board.entries()) {
      if (seat !== null) this.change(index, seat, 1);
    }
  }

  wins(index: number, seat: Seat): boolean {
    return this.winningCells[seat]![index]! > 0;
  }

  possiblyForbidden(index: number, seat: Seat): boolean {
    if (seat !== this.restricted || this.board[index] !== null || this.wins(index, seat))
      return false;
    const bit = stone[seat]!;
    let threes = 0;
    let seenFour = false;
    for (const id of containing[index]!) {
      const code = this.codes[id];
      if (code === 2 * bit) threes++;
      if (code !== 3 * bit && code !== 4 * bit) continue;
      if (code === 4 * bit) {
        const { before, after } = windows[id]!;
        if (this.board[before] === seat || this.board[after] === seat) return true;
      } else {
        if (seenFour) return true;
        seenFour = true;
      }
    }
    if (threes < 2) return false;

    // Two extensions of the same three count once, even on the same line.
    let first = -1;
    for (const { cells, before, after } of openFour[index]!) {
      if (this.board[before] !== null || this.board[after] !== null) continue;
      let count = 0;
      let signature = 0;
      for (const cell of cells) {
        const occupant = this.board[cell];
        if (occupant === seat) {
          count++;
          signature = signature * CELL_COUNT + cell;
        } else if (occupant !== null) {
          count = -1;
          break;
        }
      }
      if (count !== 2) continue;
      if (first >= 0 && first !== signature) return true;
      first = signature;
    }
    return false;
  }

  legal(index: number, seat: Seat): boolean {
    if (this.board[index] !== null) return false;
    if (!this.possiblyForbidden(index, seat)) return true;
    addWork(1000);
    return forbiddenReasons(this.board, squares[index]!, seat).length === 0;
  }

  hasLegalMove(seat: Seat): boolean {
    // Most positions have a legal point near the beginning of the board.
    for (const index of indices) {
      addWork(1);
      if (this.legal(index, seat)) return true;
    }
    return false;
  }

  moves(seat: Seat): number[] {
    addWork(CELL_COUNT);
    if (this.empty === CELL_COUNT) return [CENTER];
    const moves: number[] = [];
    for (const index of indices) {
      if (this.near[index] && this.legal(index, seat)) moves.push(index);
    }
    if (moves.length === 0 && this.empty > 0) {
      addWork(CELL_COUNT);
      const fallback = indices.find((index) => !this.near[index] && this.legal(index, seat));
      if (fallback !== undefined) moves.push(fallback);
    }
    return moves;
  }

  winningMove(seat: Seat): number {
    if (this.winningCounts[seat] === 0) return -1;
    addWork(CELL_COUNT);
    return this.winningCells[seat]!.findIndex((count) => count > 0);
  }

  // A four's last point must still win after the hypothetical placement.
  createsFork(index: number, seat: Seat, checkLegal: boolean): boolean {
    if (this.board[index] !== null) return false;
    const affected = containing[index]!;
    addWork(affected.length);
    let first = -1;
    for (const id of affected) {
      if (this.codes[id] !== 3 * stone[seat]!) continue;
      const { before, after } = windows[id]!;
      if (seat === this.restricted && (this.board[before] === seat || this.board[after] === seat))
        continue;
      const target = this.emptyXor[id]! ^ index;
      if (first !== -1 && first !== target) return !checkLegal || this.legal(index, seat);
      first = target;
    }
    return false;
  }

  priority(index: number, seat: Seat): number {
    const affected = containing[index]!;
    addWork(affected.length);
    const delta = deltas[seat]!;
    let score = 0;
    for (const id of affected) score += delta[this.codes[id]!]!;
    return score;
  }

  private updateTarget(id: number, oldSeat: number, newSeat: number): void {
    const old = this.targets[id]!;
    if (old >= 0 && --this.winningCells[oldSeat]![old]! === 0) this.winningCounts[oldSeat]!--;
    const { before, after } = windows[id]!;
    const target =
      newSeat < 0 ||
      (newSeat === this.restricted &&
        (this.board[before] === newSeat || this.board[after] === newSeat))
        ? -1
        : this.emptyXor[id]!;
    this.targets[id] = target;
    if (target >= 0 && this.winningCells[newSeat]![target]!++ === 0) this.winningCounts[newSeat]!++;
  }

  private change(index: number, seat: Seat, step: 1 | -1): void {
    const affected = containing[index]!;
    const boundary = seat === this.restricted ? adjacent[index]! : noWindows;
    const surrounding = neighbors[index]!;
    addWork(affected.length + boundary.length + surrounding.length + 1);
    this.board[index] = step === 1 ? seat : null;
    this.empty -= step;
    if (this.hashing) {
      const keyIndex = index * 2 + seat;
      this.hash ^= keys[keyIndex]!;
      this.checkHash ^= checkKeys[keyIndex]!;
    }
    const bit = stone[seat]! * step;
    for (const id of affected) {
      const previous = this.codes[id]!;
      const next = previous + bit;
      this.codes[id] = next;
      this.emptyXor[id] = this.emptyXor[id]! ^ index;
      this.score += difference[next]! - difference[previous]!;
      const oldFour = four[previous]!;
      const newFour = four[next]!;
      if (oldFour >= 0 || newFour >= 0) this.updateTarget(id, oldFour, newFour);
    }
    for (const id of boundary) {
      if (four[this.codes[id]!] === seat) this.updateTarget(id, seat, seat);
    }
    for (const neighbor of surrounding) this.near[neighbor] = this.near[neighbor]! + step;
  }

  // Return true for five. A draw or blocked black turn is handled by the caller.
  play(index: number, seat: Seat): boolean {
    const won = this.wins(index, seat);
    this.change(index, seat, 1);
    return won;
  }

  undo(index: number, seat: Seat): void {
    this.change(index, seat, -1);
  }
}
