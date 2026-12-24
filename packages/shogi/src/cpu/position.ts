import type { PlayAction } from "../action.ts";
import { handPieceKinds, sides, type Board, type Hands, type Side } from "../engine/types.ts";
import { addWork } from "../work.ts";
import { boardValue, handValue } from "./evaluate.ts";
import {
  GOLD,
  KING,
  KNIGHT,
  NORTH,
  PAWN,
  PROMOTED,
  ROOK,
  deadEnd,
  directChecks,
  jumps,
  kindOf,
  kinds,
  rank,
  rays,
  sideOf,
  slides,
  steps,
} from "./geometry.ts";

const BOARD_SIZE = 81;
const PROMOTE_MOVE = 1 << 14;
const destination = (move: number) => move & 127;
const origin = (move: number) => (move >> 7) & 127;
const squareAt = (x: number, y: number) => y * 9 + x;
const coordinates = (square: number) => ({ x: square % 9, y: Math.floor(square / 9) });

export function encode(action: PlayAction): number {
  const from =
    action.type === "move"
      ? squareAt(action.from.x, action.from.y)
      : BOARD_SIZE + kinds.indexOf(action.piece) + 1;
  return (
    (from << 7) |
    squareAt(action.to.x, action.to.y) |
    (action.type === "move" && action.promote ? PROMOTE_MOVE : 0)
  );
}

export function decode(move: number): PlayAction {
  const from = origin(move);
  const to = coordinates(destination(move));
  return from >= BOARD_SIZE
    ? { type: "drop", piece: handPieceKinds[from - BOARD_SIZE - 2]!, to }
    : { type: "move", from: coordinates(from), to, promote: (move & PROMOTE_MOVE) !== 0 };
}

// 固定された種で独立した 32 ビットの列を 2 本作る。
const handStride = 41;
const handOffset = BOARD_SIZE * 64;
const turnKey = handOffset + 64 * handStride;
function keys(seed: number): Int32Array {
  return Int32Array.from({ length: turnKey + 1 }, () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return seed;
  });
}
const key = keys(0x65704a1b);
// 同じ線形漸化式に別の種を使うと XOR の関係が残るため、値を非線形に混ぜる。
const checkKey = keys(0x2bc34ef1).map((value) => Math.imul(value ^ (value >>> 16), 0x85ebca6b));
const handIndex = (side: number, kind: number) => side * NORTH + kind;

export class SearchPosition {
  readonly board = new Uint8Array(BOARD_SIZE);
  readonly hands = new Uint8Array(64);
  readonly kings = new Int8Array([-1, -1]);
  readonly pawnFiles = new Uint8Array(18);
  turn: number;
  hash = 0;
  checkHash = 0;
  material = 0;

  constructor(view: { board: Board; hands: Hands; turn: Side }) {
    this.turn = view.turn === "south" ? 0 : 1;
    if (this.turn) this.toggle(turnKey);
    addWork(BOARD_SIZE);
    for (let square = 0; square < BOARD_SIZE; square++) {
      const piece = view.board[Math.floor(square / 9)]![square % 9];
      if (!piece) continue;
      this.setSquare(
        square,
        0,
        (kinds.indexOf(piece.kind) + 1) |
          (piece.promoted ? PROMOTED : 0) |
          (piece.side === "north" ? NORTH : 0),
      );
    }
    for (const [side, name] of sides.entries()) {
      for (const [index, kind] of handPieceKinds.entries()) {
        this.changeHand(side, index + ROOK, view.hands[name][kind]);
      }
    }
  }

  private toggle(index: number): void {
    this.hash ^= key[index]!;
    this.checkHash ^= checkKey[index]!;
  }

  private setSquare(square: number, before: number, after: number): void {
    this.board[square] = after;
    this.material += boardValue[after]![square]! - boardValue[before]![square]!;
    if (before) {
      this.toggle(square * 64 + before);
      if ((before & 31) === PAWN) this.pawnFiles[sideOf(before) * 9 + (square % 9)]!--;
    }
    if (after) {
      this.toggle(square * 64 + after);
      if ((after & 31) === PAWN) this.pawnFiles[sideOf(after) * 9 + (square % 9)]!++;
      if (kindOf(after) === KING) this.kings[sideOf(after)] = square;
    }
  }

  private changeHand(side: number, kind: number, delta: number): void {
    const slot = handIndex(side, kind);
    const old = this.hands[slot]!;
    const next = old + delta;
    this.hands[slot] = next;
    const base = handOffset + slot * handStride;
    this.toggle(base + old);
    this.toggle(base + next);
    this.material += delta * handValue(kind) * (side === 0 ? 1 : -1);
  }

  play(move: number): number {
    addWork(2);
    const from = origin(move);
    const to = destination(move);
    const captured = this.board[to]!;
    if (from >= BOARD_SIZE) {
      const kind = from - BOARD_SIZE;
      this.changeHand(this.turn, kind, -1);
      this.setSquare(to, 0, handIndex(this.turn, kind));
    } else {
      const piece = this.board[from]!;
      if (captured) this.changeHand(this.turn, kindOf(captured), 1);
      this.setSquare(from, piece, 0);
      this.setSquare(to, captured, piece | (move & PROMOTE_MOVE ? PROMOTED : 0));
    }
    this.turn ^= 1;
    this.toggle(turnKey);
    return captured;
  }

  undo(move: number, captured: number): void {
    this.turn ^= 1;
    this.toggle(turnKey);
    const from = origin(move);
    const to = destination(move);
    const piece = this.board[to]!;
    this.setSquare(to, piece, captured);
    if (from >= BOARD_SIZE) {
      this.changeHand(this.turn, from - BOARD_SIZE, 1);
    } else {
      this.setSquare(from, 0, move & PROMOTE_MOVE ? piece & ~PROMOTED : piece);
      if (captured) this.changeHand(this.turn, kindOf(captured), -1);
    }
  }

  /** 手番だけを渡す（レート戦の CPU の null move 用）。 */
  pass(): void {
    this.turn ^= 1;
    this.toggle(turnKey);
  }

  attacked(square: number, by: number): boolean {
    if (square < 0) return false;
    addWork(1);
    const lines = rays[square]!;
    for (let direction = 0; direction < 8; direction++) {
      const ray = lines[direction]!;
      const bit = 1 << ((direction + 4) & 7);
      for (let distance = 0; distance < ray.length; distance++) {
        const piece = this.board[ray[distance]!]!;
        if (!piece) continue;
        if (sideOf(piece) === by && (slides[piece]! | (distance === 0 ? steps[piece]! : 0)) & bit)
          return true;
        break;
      }
    }
    const knight = handIndex(by, KNIGHT);
    return jumps[by ^ 1]![square]!.some((from) => this.board[from] === knight);
  }

  inCheck(): boolean {
    return this.attacked(this.kings[this.turn]!, this.turn ^ 1);
  }

  capture(move: number): number {
    return this.board[destination(move)]!;
  }

  movingPiece(move: number): number {
    const from = origin(move);
    return from < BOARD_SIZE ? this.board[from]! : handIndex(this.turn, from - BOARD_SIZE);
  }

  promotes(move: number): boolean {
    return (move & PROMOTE_MOVE) !== 0;
  }

  moves(mode: "all" | "captures" | "checks" = "all"): number[] {
    const moves: number[] = [];
    this.generate(mode, (move) => {
      moves.push(move);
      return false;
    });
    return moves;
  }

  hasMove(): boolean {
    return this.generate("all", () => true);
  }

  hasMateInOne(): boolean {
    return this.generate("checks", (move) => {
      const captured = this.play(move);
      const mate = !this.hasMove();
      this.undo(move, captured);
      return mate;
    });
  }

  private discoveries(target: number, side: number): number[] {
    const found: number[] = [];
    addWork(8);
    for (const [direction, ray] of rays[target]!.entries()) {
      let screen = -1;
      for (const square of ray) {
        const piece = this.board[square]!;
        if (!piece) continue;
        if (sideOf(piece) !== side) break;
        if (screen === -1) {
          screen = square;
        } else {
          if (slides[piece]! & (1 << ((direction + 4) & 7))) found.push(screen);
          break;
        }
      }
    }
    return found;
  }

  private generate(
    mode: "all" | "captures" | "checks",
    visit: (move: number) => boolean,
    pawnCheck = -1,
  ): boolean {
    const side = this.turn;
    const ownKing = this.kings[side]!;
    const enemyKing = this.kings[side ^ 1]!;
    const checked = this.inCheck();
    const kingX = ownKing % 9;
    const kingY = Math.floor(ownKing / 9);
    const board = this.board;
    const filterChecks = mode === "checks" && enemyKing >= 0 && !this.attacked(enemyKing, side);
    const masks = filterChecks ? directChecks[side]![enemyKing] : undefined;
    const discoveries = filterChecks ? this.discoveries(enemyKing, side) : [];
    addWork(BOARD_SIZE);
    const consider = (
      piece: number,
      from: number,
      to: number,
      verify: boolean,
      promote = false,
    ): boolean => {
      addWork(1);
      const captured = board[to]!;
      if (captured && (sideOf(captured) === side || kindOf(captured) === KING)) return false;
      if (mode === "captures" && !captured) return false;
      const drop = from >= BOARD_SIZE;
      const kind = kindOf(piece);
      if (pawnCheck !== -1 && kind !== KING && to !== pawnCheck) return false;
      if (!promote && !(piece & PROMOTED) && deadEnd(kind, rank(to, side))) return false;
      const placed = promote ? piece | PROMOTED : piece;
      if (masks && !(masks[to]! & (1 << (placed & 31))) && !discoveries.includes(from))
        return false;
      const pawnDropCheck = drop && kind === PAWN && to + (side === 0 ? -9 : 9) === enemyKing;
      if (verify || mode === "checks" || pawnDropCheck) {
        if (!drop) board[from] = 0;
        board[to] = placed;
        const safe = !verify || !this.attacked(kind === KING ? to : ownKing, side ^ 1);
        const checks = mode !== "checks" || (safe && this.attacked(enemyKing, side));
        board[to] = captured;
        if (!drop) board[from] = piece;
        if (!safe || !checks) return false;
      }
      const move = (from << 7) | to | (promote ? PROMOTE_MOVE : 0);
      if (pawnDropCheck) {
        const taken = this.play(move);
        const response = this.generate("all", () => true, to);
        this.undo(move, taken);
        if (!response) return false;
      }
      return visit(move);
    };

    for (let from = 0; from < BOARD_SIZE; from++) {
      const piece = board[from]!;
      if (!piece || sideOf(piece) !== side) continue;
      const kind = kindOf(piece);
      const x = from % 9;
      const y = Math.floor(from / 9);
      const verify =
        checked ||
        kind === KING ||
        x === kingX ||
        y === kingY ||
        Math.abs(x - kingX) === Math.abs(y - kingY);
      const canPromote = !(piece & PROMOTED) && kind !== KING && kind !== GOLD;
      const considerMove = (to: number): boolean =>
        consider(piece, from, to, verify) ||
        (canPromote &&
          (rank(from, side) <= 2 || rank(to, side) <= 2) &&
          consider(piece, from, to, verify, true));
      if ((piece & 31) === KNIGHT) {
        for (const to of jumps[side]![from]!) if (considerMove(to)) return true;
      } else {
        const slide = slides[piece]!;
        const step = steps[piece]!;
        for (let direction = 0; direction < 8; direction++) {
          const bit = 1 << direction;
          if (!((step | slide) & bit)) continue;
          for (const to of rays[from]![direction]!) {
            if (considerMove(to)) return true;
            if (!(slide & bit) || board[to]) break;
          }
        }
      }
    }
    if (mode === "captures" || pawnCheck !== -1) return false;
    for (let kind = ROOK; kind <= PAWN; kind++) {
      const piece = handIndex(side, kind);
      if (!this.hands[piece]) continue;
      addWork(BOARD_SIZE);
      for (let to = 0; to < BOARD_SIZE; to++) {
        if (board[to] || (kind === PAWN && this.pawnFiles[side * 9 + (to % 9)])) continue;
        if (consider(piece, BOARD_SIZE + kind, to, checked)) return true;
      }
    }
    return false;
  }
}
