import type { Seat } from "@tetraboard/game-core";
import { DIRECTIONS, SIZE } from "@tetraboard/gomoku/board";
import { colors, teamForColor } from "../colors.ts";
import { activeSeats, type EndReason, type FourGomokuView } from "../game.ts";
import { addWork } from "../work.ts";

export const CELL_COUNT = SIZE * SIZE;
export const CENTER = Math.floor(CELL_COUNT / 2);
export const square = (index: number) => ({ x: index % SIZE, y: Math.floor(index / SIZE) });
const onBoard = (x: number, y: number) => x >= 0 && x < SIZE && y >= 0 && y < SIZE;
const indices = Array.from({ length: CELL_COUNT }, (_, index) => index);
const windows: number[][] = [];
const cellWindows = indices.map(() => [] as number[]);
const windowXor: number[] = [];

for (const index of indices) {
  const { x, y } = square(index);
  for (const { x: dx, y: dy } of DIRECTIONS) {
    if (!onBoard(x + dx * 4, y + dy * 4)) continue;
    const cells = Array.from({ length: 5 }, (_, offset) => index + offset * (dx + dy * SIZE));
    for (const cell of cells) cellWindows[cell]!.push(windows.length);
    windows.push(cells);
    windowXor.push(cells.reduce((xor, cell) => xor ^ cell, 0));
  }
}

const neighbors = indices.map((index) => {
  const { x, y } = square(index);
  const cells: number[] = [];
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      if ((dx !== 0 || dy !== 0) && onBoard(x + dx, y + dy)) cells.push((y + dy) * SIZE + x + dx);
    }
  }
  return cells;
});

// 陣営ごとの石数を 3 ビットずつ詰める。単一陣営の窓だけ評価表に載せる。
const stone = [1, 8, 64, 512];
const windowPoints = [0, 2, 18, 130, 900, 0] as const;
const codeCount = 1 << 12;
const owners = new Int8Array(codeCount).fill(-1);
const points = new Int16Array(codeCount);
const fours = new Int8Array(codeCount).fill(-1);
for (const [side, bit] of stone.entries()) {
  for (let count = 1; count <= 5; count++) {
    const code = bit * count;
    owners[code] = side;
    points[code] = windowPoints[count]!;
    if (count === 4) fours[code] = side;
  }
}

type TurnState = {
  turn: Seat | null;
  order: readonly Seat[];
  ranks: readonly number[];
  reason: EndReason | null;
  winner: number | null;
};

export class Position {
  readonly board = new Int8Array(CELL_COUNT).fill(-1);
  readonly sides: readonly number[];
  readonly doubles: boolean;
  readonly scores = new Int32Array(4);
  readonly winningCounts = new Int16Array(4);
  readonly winningCells = stone.map(() => new Uint8Array(CELL_COUNT));
  private readonly codes = new Int16Array(windows.length);
  private readonly emptyXor = Uint8Array.from(windowXor);
  private readonly near = new Uint8Array(CELL_COUNT);
  empty = CELL_COUNT;
  state: TurnState;

  constructor(
    view: FourGomokuView & { colors: NonNullable<FourGomokuView["colors"]>; turn: Seat },
  ) {
    const assigned = view.colors;
    this.doubles = view.mode === "doubles";
    this.sides = assigned.map((color, seat) => (this.doubles ? teamForColor[color] : seat));
    const active = activeSeats(view);
    const ordered = colors.map((color) => assigned.indexOf(color));
    const start = ordered.indexOf(view.turn);
    const order = [...ordered.slice(start), ...ordered.slice(0, start)].filter((seat) =>
      active.includes(seat),
    );
    const ranks = assigned.map(
      (_, seat) => view.standings.find((entry) => entry.seat === seat)?.rank ?? 0,
    );
    this.state = { turn: view.turn, order, ranks, reason: null, winner: null };
    addWork(CELL_COUNT);
    for (const [index, seat] of view.board.entries()) {
      if (seat === null) continue;
      this.changeBoard(index, seat, 1);
      this.empty--;
    }
  }

  moves(): number[] {
    addWork(CELL_COUNT);
    if (this.empty === CELL_COUNT) return [CENTER];
    return indices.filter((index) => this.board[index] === -1 && this.near[index]! > 0);
  }

  wins(index: number, seat: Seat): boolean {
    return this.winningCells[this.sides[seat]!]![index]! > 0;
  }

  // 三つ石がある窓の残り 2 点のうち、着手後に空く点を比べる。
  createsFork(index: number, seat: Seat): boolean {
    if (this.board[index] !== -1) return false;
    const affected = cellWindows[index]!;
    const three = 3 * stone[this.sides[seat]!]!;
    addWork(affected.length);
    let first = -1;
    for (const window of affected) {
      if (this.codes[window] !== three) continue;
      const target = this.emptyXor[window]! ^ index;
      if (first !== -1 && first !== target) return true;
      first = target;
    }
    return false;
  }

  private changeBoard(index: number, seat: Seat, step: 1 | -1): void {
    const affected = cellWindows[index]!;
    const surrounding = neighbors[index]!;
    addWork(affected.length + surrounding.length + 1);
    this.board[index] = step === 1 ? seat : -1;
    const bit = stone[this.sides[seat]!]! * step;
    const { codes, emptyXor, scores, winningCells, winningCounts } = this;
    for (const window of affected) {
      const previous = codes[window]!;
      const next = previous + bit;
      const before = owners[previous]!;
      const after = owners[next]!;
      const blank = emptyXor[window]!;
      const nextBlank = blank ^ index;
      codes[window] = next;
      emptyXor[window] = nextBlank;
      if (before >= 0) scores[before] = scores[before]! - points[previous]!;
      if (after >= 0) scores[after] = scores[after]! + points[next]!;
      const oldFour = fours[previous]!;
      if (oldFour >= 0) {
        const cells = winningCells[oldFour]!;
        if (--cells[blank]! === 0) winningCounts[oldFour]!--;
      }
      const newFour = fours[next]!;
      if (newFour >= 0) {
        const cells = winningCells[newFour]!;
        if (cells[nextBlank]!++ === 0) winningCounts[newFour]!++;
      }
    }
    for (const neighbor of surrounding) this.near[neighbor] = this.near[neighbor]! + step;
  }

  play(index: number): TurnState {
    const previous = this.state;
    const seat = previous.turn!;
    const won = this.wins(index, seat);
    this.changeBoard(index, seat, 1);
    this.empty--;
    const order = previous.order.slice(1);
    const ranks = [...previous.ranks];
    let reason: EndReason | null = null;
    let winner: number | null = null;
    const nextRank = () => [1, 2, 3, 4].find((rank) => !ranks.includes(rank))!;

    // apply と同じ順で、完成、残り 1 人、満盤を処理する。
    if (won && this.doubles) {
      reason = "five";
      winner = this.sides[seat]!;
    } else {
      if (won) ranks[seat] = nextRank();
      else order.push(seat);
      if (order.length === 1) {
        ranks[order[0]!] = nextRank();
        reason = "ranked";
      } else if (this.empty === 0) {
        if (!this.doubles) {
          const rank = nextRank();
          for (const other of order) ranks[other] = rank;
        }
        reason = "board_full";
      }
    }
    this.state = { turn: reason ? null : order[0]!, order, ranks, reason, winner };
    return previous;
  }

  undo(index: number, previous: TurnState): void {
    this.changeBoard(index, previous.turn!, -1);
    this.empty++;
    this.state = previous;
  }
}
