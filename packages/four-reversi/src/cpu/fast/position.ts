import type { Seat } from "@tetraboard/game-core";
import { SIZE } from "../../board.ts";
import type { EndReason, FourReversiView } from "../../game.ts";
import { colors, seats, teamForColor } from "../../turn.ts";

export const boardSize = SIZE * SIZE;
const directionCount = 8;
const rayStride = directionCount * SIZE;
const rays = new Int8Array(boardSize * rayStride).fill(-1);
export const neighbors = new Int8Array(boardSize * directionCount).fill(-1);
for (let cell = 0; cell < boardSize; cell++) {
  let direction = 0;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) continue;
      let x = (cell % SIZE) + dx;
      let y = Math.floor(cell / SIZE) + dy;
      let offset = cell * rayStride + direction * SIZE;
      while (x >= 0 && x < SIZE && y >= 0 && y < SIZE) {
        rays[offset++] = y * SIZE + x;
        x += dx;
        y += dy;
      }
      neighbors[cell * directionCount + direction] = rays[cell * rayStride + direction * SIZE]!;
      direction++;
    }
  }
}

export const fastWorkLimit = Symbol("fast CPU work limit");

export class FastWork {
  used = 0;
  readonly limit: number;

  constructor(limit = Infinity) {
    this.limit = limit;
  }

  add(amount: number) {
    if (this.used + amount > this.limit) throw fastWorkLimit;
    this.used += amount;
  }
}

const endReasons = [null, "board_full", "all_passed", "last_player", "team_eliminated"] as const;
const boardFull = 1;
const allPassed = 2;

export function createPositionScratch() {
  return {
    board: new Int8Array(boardSize),
    counts: new Int16Array(4),
    active: new Uint8Array(4).fill(1),
    order: new Uint8Array(4),
    colorIndex: new Uint8Array(4),
    teams: new Uint8Array(4),
    eliminatedRanks: new Uint8Array(4),
    captured: new Uint8Array(boardSize),
    capturedCounts: new Uint8Array(4),
    // 返した石の位置と元の席を 1 バイトに詰める。
    flips: new Uint8Array(boardSize * boardSize),
    placed: new Uint8Array(boardSize),
    flipCounts: new Uint8Array(boardSize),
    previousPassed: new Uint8Array(boardSize),
    previousEnd: new Uint8Array(boardSize),
    previousTurn: new Uint8Array(boardSize),
    turnStack: new Int8Array(boardSize),
    // 同じ盤では席ごとの合法手数を評価と手番の決定で使い回す。
    mobility: new Int8Array((boardSize + 1) * 4).fill(-1),
  };
}

export class FastPosition {
  readonly #scratch = createPositionScratch();
  readonly board = this.#scratch.board;
  readonly counts = this.#scratch.counts;
  readonly active = this.#scratch.active;
  readonly order = this.#scratch.order;

  readonly work: FastWork;
  readonly mode: FourReversiView["mode"];
  turn: Seat | null;
  empty = 0;
  #ply = 0;
  #swaps = 0;
  #flipTop = 0;
  #passed: number;
  #end: number;

  private constructor(view: FourReversiView, work: FastWork) {
    this.work = work;
    this.mode = view.mode;
    this.turn = view.turn;
    this.#passed = view.passed.reduce((mask, seat) => mask | (1 << seat), 0);
    this.#end = endReasons.indexOf(view.end?.reason ?? null);
    for (const [index, owner] of view.board.entries()) {
      this.board[index] = owner ?? -1;
      if (owner === null) this.empty++;
      else this.counts[owner]!++;
    }
    for (const [index, color] of colors.entries()) {
      const seat = view.colors!.indexOf(color);
      this.order[index] = seat;
      this.#scratch.colorIndex[seat] = index;
      this.#scratch.teams[seat] = teamForColor[color];
    }
    for (const [index, { seat }] of view.eliminated.entries()) {
      this.active[seat] = 0;
      this.#scratch.eliminatedRanks[seat] = seats.length - index;
    }
  }

  static fromView(view: FourReversiView, work = new FastWork()): FastPosition | null {
    return view.colors === null ? null : new FastPosition(view, work);
  }

  get reason(): EndReason | null {
    return endReasons[this.#end]!;
  }

  get passedMask(): number {
    return this.#passed;
  }

  #capture(square: number, seat: Seat): number {
    this.#scratch.capturedCounts.fill(0);
    let count = 0;
    const start = square * rayStride;
    for (let ray = start; ray < start + rayStride; ray += SIZE) {
      for (let offset = ray; rays[offset]! >= 0; offset++) {
        const cell = this.board[rays[offset]!]!;
        if (cell < 0) break;
        if (cell === seat) {
          for (let index = ray; index < offset; index++) {
            const flipped = rays[index]!;
            this.#scratch.captured[count++] = flipped;
            this.#scratch.capturedCounts[this.board[flipped]!]!++;
          }
          break;
        }
      }
    }
    if (count === 0) return 0;
    for (const other of seats) {
      if (
        other !== seat &&
        this.active[other] &&
        this.#scratch.capturedCounts[other] === this.counts[other]
      )
        return 0;
    }
    return count;
  }

  #moves(seat: Seat, output?: Uint8Array, offset = 0): number {
    const cache = this.#ply * 4 + seat;
    if (!output && this.#scratch.mobility[cache]! >= 0) return this.#scratch.mobility[cache]!;
    this.work.add(this.empty);
    let length = 0;
    for (let square = 0; square < boardSize; square++) {
      if (this.board[square] !== -1 || this.#capture(square, seat) === 0) continue;
      if (output) output[offset + length] = square;
      length++;
    }
    this.#scratch.mobility[cache] = length;
    return length;
  }

  legalMoves(output: Uint8Array, offset = 0): number {
    return this.turn === null ? 0 : this.#moves(this.turn, output, offset);
  }

  mobility(seat: Seat): number {
    return this.#moves(seat);
  }

  play(square: number, nextMoves?: Uint8Array): number {
    const seat = this.turn;
    if (seat === null || this.board[square] !== -1) throw new Error("速い盤の着手が不正です");
    // 戻す仕事も先に確保し、上限で止まったときも盤を戻せるようにする。
    this.work.add(3);
    const flipped = this.#capture(square, seat);
    if (flipped === 0) throw new Error("速い盤の着手で石が返りません");
    const ply = this.#ply++;
    this.#scratch.placed[ply] = square;
    this.#scratch.flipCounts[ply] = flipped;
    this.#scratch.previousTurn[ply] = seat;
    this.#scratch.previousPassed[ply] = this.#passed;
    this.#scratch.previousEnd[ply] = this.#end;
    this.#passed = 0;
    this.board[square] = seat;
    this.counts[seat]!++;
    for (let index = 0; index < flipped; index++) {
      const cell = this.#scratch.captured[index]!;
      const previous = this.board[cell]!;
      this.#scratch.flips[this.#flipTop++] = cell * 4 + previous;
      this.board[cell] = seat;
      this.counts[previous]!--;
      this.counts[seat]!++;
    }
    this.empty--;
    this.#scratch.mobility.fill(-1, this.#ply * 4, (this.#ply + 1) * 4);
    try {
      return this.#resolve(seat, nextMoves);
    } catch (error) {
      this.undo();
      throw error;
    }
  }

  #resolve(seat: Seat, nextMoves?: Uint8Array): number {
    this.turn = null;
    if (this.empty === 0) {
      this.#end = boardFull;
      return 0;
    }
    const color = this.#scratch.colorIndex[seat]!;
    for (let step = 1; step <= seats.length; step++) {
      const next = this.order[(color + step) % seats.length]!;
      if (!this.active[next]) continue;
      const count = this.#moves(next, nextMoves);
      if (count > 0) {
        this.turn = next;
        return count;
      }
      this.#passed |= 1 << next;
    }
    this.#end = allPassed;
    return 0;
  }

  undo() {
    const ply = --this.#ply;
    const seat = this.#scratch.previousTurn[ply]!;
    this.board[this.#scratch.placed[ply]!] = -1;
    this.counts[seat]!--;
    for (let index = 0; index < this.#scratch.flipCounts[ply]!; index++) {
      const flip = this.#scratch.flips[--this.#flipTop]!;
      const previous = flip % 4;
      this.board[flip >> 2] = previous;
      this.counts[previous]!++;
      this.counts[seat]!--;
    }
    this.empty++;
    this.turn = seat;
    this.#passed = this.#scratch.previousPassed[ply]!;
    this.#end = this.#scratch.previousEnd[ply]!;
  }

  withTurn(seat: Seat) {
    this.#scratch.turnStack[this.#swaps++] = this.turn ?? -1;
    this.turn = seat;
  }

  undoTurn() {
    const previous = this.#scratch.turnStack[--this.#swaps]!;
    this.turn = previous < 0 ? null : previous;
  }

  rank(seat: Seat): number {
    if (this.mode === "doubles") {
      const team = this.#scratch.teams[seat]!;
      let difference = 0;
      for (const other of seats) {
        const teammate = this.#scratch.teams[other] === team;
        if (!this.active[other]) return teammate ? 2 : 1;
        difference += (teammate ? 1 : -1) * this.counts[other]!;
      }
      return difference < 0 ? 2 : 1;
    }
    if (!this.active[seat]) return this.#scratch.eliminatedRanks[seat]!;
    const own = this.counts[seat]!;
    let rank = 1;
    for (const other of seats) {
      if (this.active[other] && this.counts[other]! > own) rank++;
    }
    return rank;
  }
}

export function isSoloWin(position: FastPosition, root: Seat): boolean {
  return (
    position.turn === null &&
    seats.every(
      (seat) =>
        seat === root || !position.active[seat] || position.counts[seat]! < position.counts[root]!,
    )
  );
}
