import {
  eliminateBatch,
  finishIfDrawAgreed,
  finishIfEliminated,
} from "../../engine/progression.ts";
import {
  handPieceKinds,
  sides,
  type AttackReason,
  type AttackRelation,
  type FourShogiAction,
  type FourShogiState,
  type HandPieceKind,
  type Side,
} from "../../engine/types.ts";
import {
  ahead,
  checked,
  destinations,
  enemyMasks,
  fastPiece,
  finalRank,
  hits,
  indexOf,
  neighbors,
  pawnFile,
  promotion,
  squares,
  type FastPiece,
  type FlatBoard,
} from "./board.ts";

export const fastWorkLimit = Symbol("fast CPU work limit");

// 合法手の試行、攻撃分類、着手の確定、評価を別々に数える。
// 各処理の上限は盤のマス数と陣営数で決まる。
export class FastWork {
  used = 0;
  readonly limit: number;
  constructor(limit = Infinity) {
    this.limit = limit;
  }
  spend(amount = 1) {
    if (this.used + amount > this.limit) throw fastWorkLimit;
    this.used += amount;
  }
}

const noSquare = -1;
export type FastMove = {
  from: number;
  to: number;
  piece: FastPiece;
  captured: FastPiece | null;
  promote?: true;
  checks?: number;
  relations?: AttackRelation[];
};

export function actionOf(move: FastMove): FourShogiAction {
  return move.from === noSquare
    ? { type: "dropPiece", to: squares[move.to]!, pieceKind: move.piece.kind as HandPieceKind }
    : {
        type: "movePiece",
        from: squares[move.from]!,
        to: squares[move.to]!,
        promote: move.promote === true,
      };
}

function onBoard(board: FlatBoard, move: FastMove, read: () => boolean): boolean {
  const { from, to, piece, captured } = move;
  const previous = from === noSquare ? null : board[from]!;
  if (from !== noSquare) board[from] = null;
  board[to] = piece;
  try {
    return read();
  } finally {
    board[to] = captured;
    if (from !== noSquare) board[from] = previous;
  }
}

function checkMask(
  board: FlatBoard,
  kings: readonly number[],
  enemies: readonly number[],
  active: number,
) {
  let result = 0;
  for (let side = 0; side < 4; side++) {
    const bit = 1 << side;
    if (active & bit && checked(board, kings[side]!, enemies[side]!)) result |= bit;
  }
  return result;
}

const noRecaptures = { south: [], west: [], north: [], east: [] } as const;
const others = sides.map((side) => sides.filter((other) => other !== side));

export class FastPosition {
  readonly board: FlatBoard;
  readonly kings: readonly number[];
  active: number;
  enemies: readonly number[];
  checks: number;
  // 盤は平坦な探索用の配列を正とする。進行の共通処理には盤を読まない関数だけを使う。
  private metadata: FourShogiState;
  get state():
    | Omit<Extract<FourShogiState, { status: "playing" }>, "board">
    | Omit<Extract<FourShogiState, { status: "finished" }>, "board"> {
    return this.metadata;
  }
  private legal: FastMove[] | undefined;

  readonly work: FastWork;
  constructor(
    state: FourShogiState,
    work: FastWork,
    board?: FlatBoard,
    kings?: readonly number[],
    checks?: number,
  ) {
    this.metadata = state;
    this.work = work;
    this.board =
      board ?? state.board.flatMap((row) => row.map((piece) => piece && fastPiece(piece)));
    this.kings =
      kings ??
      sides.map((side) =>
        this.board.findIndex((piece) => piece?.side === side && piece.kind === "king"),
      );
    this.active = state.eliminations.reduce(
      (mask, { side }) => mask & ~(1 << sides.indexOf(side)),
      15,
    );
    this.enemies = enemyMasks(state.mode, this.active);
    this.checks = checks ?? checkMask(this.board, this.kings, this.enemies, this.active);
  }

  withTurn(side: number): FastPosition {
    const state = this.metadata;
    const turn = sides[side];
    if (state.status === "finished" || turn === state.turn) return this;
    if (!turn || !(this.active & (1 << side))) throw new Error("手番の陣営が残っていません");
    this.work.spend();
    const current = sides.indexOf(state.turn);
    let passed = 0;
    for (let index = current; index !== side; index = (index + 1) % sides.length)
      passed |= 1 << index;
    // パスでも通過した陣営の攻撃履歴と取り返しの猶予を消費する。
    const attackRelations = state.attackRelations.flatMap((relation) => {
      const pendingSides = relation.pendingSides.filter(
        (pending) => !(passed & (1 << sides.indexOf(pending))),
      );
      return pendingSides.length ? [{ ...relation, pendingSides }] : [];
    });
    const recaptureSquares = { ...state.recaptureSquares };
    for (const [index, skipped] of sides.entries())
      if (passed & (1 << index)) recaptureSquares[skipped] = [];
    return new FastPosition(
      { ...state, turn, attackRelations, recaptureSquares },
      this.work,
      this.board,
      this.kings,
      this.checks,
    );
  }

  private canCapture(side: number, piece: FastPiece | null): boolean {
    return (
      piece === null ||
      (piece.kind !== "king" &&
        piece.owner !== side &&
        ((this.enemies[side]! & (1 << piece.owner)) !== 0 ||
          (this.active & (1 << piece.owner)) === 0))
    );
  }

  private *trials(side: number, pawnCheck?: number): Generator<FastMove> {
    const board = this.board;
    for (let from = 0; from < 81; from++) {
      const piece = board[from];
      if (piece?.owner !== side) continue;
      const targets =
        pawnCheck === undefined || piece.kind === "king"
          ? destinations(board, piece, from)
          : hits(board, piece, from, pawnCheck)
            ? [pawnCheck]
            : [];
      const ordered =
        piece.kind === "rook" && pawnCheck === undefined
          ? targets.toSorted((a, b) => a - b)
          : targets;
      for (const to of ordered) {
        const captured = board[to]!;
        if (!this.canCapture(side, captured)) continue;
        if (piece.kind !== "pawn" || piece.promoted || !finalRank[side]![to])
          yield { from, to, piece, captured };
        if (
          !piece.promoted &&
          piece.kind !== "king" &&
          piece.kind !== "gold" &&
          (promotion[side]![from] || promotion[side]![to])
        )
          yield {
            from,
            to,
            piece: fastPiece({ ...piece, promoted: true }),
            captured,
            promote: true,
          };
      }
    }
    if (pawnCheck !== undefined) return;
    const hand = this.state.hands[sides[side]!];
    if (handPieceKinds.every((kind) => hand[kind] === 0)) return;
    const files = new Uint8Array(9);
    if (hand.pawn > 0) {
      for (let square = 0; square < 81; square++) {
        const piece = board[square];
        if (piece?.owner === side && piece.kind === "pawn" && !piece.promoted)
          files[pawnFile[side]![square]!] = 1;
      }
    }
    for (const kind of handPieceKinds) {
      if (hand[kind] <= 0) continue;
      const piece = fastPiece({
        side: sides[side]!,
        id: this.state.nextPieceId,
        kind,
        promoted: false,
      });
      for (let to = 0; to < 81; to++) {
        if (board[to]) continue;
        if (kind === "pawn") {
          if (finalRank[side]![to] || files[pawnFile[side]![to]!]) continue;
          const target = board[ahead[side]![to]!];
          if (target?.kind === "king" && !(this.active & (1 << target.owner))) continue;
        }
        yield { from: noSquare, to, piece, captured: null };
      }
    }
  }

  private *ordinary(side: number, pawnCheck?: number): Generator<FastMove> {
    this.work.spend();
    const enemies = this.enemies[side]!;
    for (const move of this.trials(side, pawnCheck)) {
      this.work.spend();
      const { piece, to, from } = move;
      const king = piece.kind === "king" ? to : this.kings[side]!;
      const legal = onBoard(this.board, move, () => {
        if (checked(this.board, king, enemies)) return false;
        if (from !== noSquare || piece.kind !== "pawn") return true;
        const target = this.board[ahead[side]![to]!];
        return (
          target?.kind !== "king" ||
          !(enemies & (1 << target.owner)) ||
          !this.ordinary(target.owner, to).next().done
        );
      });
      if (legal) yield move;
    }
  }

  private restricted(side: number): number {
    if (!this.usesRestriction(side)) return 0;
    const attackers = [0, 0, 0, 0];
    for (const relation of this.state.attackRelations) {
      const target = sides.indexOf(relation.target);
      const attacker = sides.indexOf(relation.attacker);
      if (target !== side && attacker !== side) attackers[target]! |= 1 << attacker;
    }
    return attackers.reduce(
      (mask, bits, target) => mask | (bits & (bits - 1) ? 1 << target : 0),
      0,
    );
  }

  private usesRestriction(side: number): boolean {
    return (
      this.active === 15 &&
      this.state.mode === "singles" &&
      this.state.threePlayerAttackProhibited &&
      !(this.checks & (1 << side))
    );
  }

  legalMoves(): FastMove[] {
    if (this.state.status === "finished") return [];
    if (this.legal) return this.legal;
    const side = sides.indexOf(this.state.turn);
    return (this.legal = this.filtered(side, this.restricted(side)));
  }

  private attackTargets(side: number, move: FastMove): number {
    return this.classify(side, move).reduce(
      (bits, entry) => bits | (1 << sides.indexOf(entry.target)),
      0,
    );
  }

  private filtered(side: number, restricted: number): FastMove[] {
    const moves = [...this.ordinary(side)];
    if (!restricted) return moves;
    const classified = moves.map((move) => ({ move, targets: this.attackTargets(side, move) }));
    return this.avoidAttacks(restricted, classified);
  }

  private avoidAttacks(
    restricted: number,
    classified: readonly { move: FastMove; targets: number }[],
  ) {
    const avoidable = classified.reduce((mask, { targets }) => mask | (restricted & ~targets), 0);
    return classified
      .filter(({ move, targets }) => {
        const blocked = targets & avoidable;
        if (!blocked) return true;
        const checks = this.checksAfter(move);
        if (blocked & ~checks) return false;
        // 即詰みは三人目でも許される。応手には三人攻撃制限を掛けない。
        const next = this.moved(move, checks);
        return sides.every(
          (_, target) => !(blocked & (1 << target)) || next.ordinary(target).next().done,
        );
      })
      .map(({ move }) => move);
  }

  private hasLegalMove(side: number): boolean {
    const restricted = this.restricted(side);
    if (!restricted) return !this.ordinary(side).next().done;

    const classified: { move: FastMove; targets: number }[] = [];
    for (const move of this.ordinary(side)) {
      const targets = this.attackTargets(side, move);
      // 全ての制限対象を避ける手が一つあれば、他の候補で制限がどう変わっても合法。
      if (!(targets & restricted)) return true;
      classified.push({ move, targets });
    }
    this.legal = this.avoidAttacks(restricted, classified);
    return this.legal.length > 0;
  }

  checksAfter(move: FastMove): number {
    if (move.checks === undefined) {
      this.work.spend();
      const kings = this.kingsAfter(move);
      onBoard(this.board, move, () => {
        move.checks = checkMask(this.board, kings, this.enemies, this.active);
        return true;
      });
    }
    return move.checks!;
  }

  private kingsAfter(move: FastMove): readonly number[] {
    if (move.piece.kind !== "king") return this.kings;
    const kings = [...this.kings];
    kings[move.piece.owner] = move.to;
    return kings;
  }

  private classify(side: number, move: FastMove, boardAfter?: FlatBoard): AttackRelation[] {
    if (move.relations) return move.relations;
    this.work.spend(4);
    const { state, board } = this;
    const { from, to, piece, captured } = move;
    const mover = sides[side]!;
    if (
      !this.usesRestriction(side) ||
      (captured && state.recaptureSquares[mover].some((square) => indexOf(square) === to))
    )
      return (move.relations = []);

    const after = boardAfter ?? this.boardAfter(move);
    const oldPiece = board[from];
    const checks = this.checksAfter(move);
    // 動かした駒と、移動元が空いたことで利きが伸びる飛車だけが新たに利き得る。
    const changed = piece.kind === "king" ? [] : [to];
    if (from !== noSquare) {
      const origin = squares[from]!;
      for (const [square, occupant] of after.entries()) {
        if (
          square !== to &&
          occupant?.kind === "rook" &&
          (squares[square]!.x === origin.x || squares[square]!.y === origin.y)
        )
          changed.push(square);
      }
    }
    const threats = changed
      .filter((square) => after[square]!.owner === side)
      .map((square) => ({
        attacking: after[square]!,
        previous: square === to ? oldPiece : after[square],
        oldSquare: square === to ? from : square,
        targets: destinations(after, after[square]!, square),
      }));
    const relations: AttackRelation[] = [];
    for (let target = 0; target < 4; target++) {
      const king = this.kings[target]!;
      if (target === side || king < 0) continue;
      const targetSide = sides[target]!;
      const reasons: AttackReason[] = [];
      const targetPieceIds: number[] = [];
      if (checks & ~this.checks & (1 << target)) reasons.push("check");
      if (piece.kind !== "king" && captured?.owner === target && captured.kind !== "pawn")
        reasons.push("capture");

      const exempt = state.attackRelations.filter(
        (relation) => relation.target === targetSide && relation.reasons.includes("threat"),
      );
      for (const { attacking, previous, oldSquare, targets } of threats) {
        for (const square of targets) {
          const victim = after[square];
          if (
            victim?.owner !== target ||
            victim.kind === "king" ||
            targetPieceIds.includes(victim.id)
          )
            continue;
          if (previous && hits(board, previous, oldSquare, square)) continue;
          if (exempt.some((relation) => relation.targetPieceIds.includes(victim.id))) continue;
          if (
            victim.kind === "pawn" &&
            (Math.abs(squares[square]!.x - squares[king]!.x) > 2 ||
              Math.abs(squares[square]!.y - squares[king]!.y) > 2)
          )
            continue;
          if (
            victim.kind !== "rook" &&
            (attacking.kind === "rook" || (victim.kind === "pawn" && attacking.kind !== "pawn")) &&
            after.some(
              (defender, at) => defender?.owner === target && hits(after, defender, at, square),
            )
          )
            continue;
          targetPieceIds.push(victim.id);
        }
      }
      if (targetPieceIds.length) reasons.push("threat");

      const nearby = neighbors[king]!;
      const opened = captured?.owner === target && nearby.includes(to);
      const newBlockade = (at: number) => {
        const attacking = after[at];
        if (!attacking || attacking.owner === target || attacking.kind === "king") return false;
        if (
          !nearby.some(
            (square) => after[square]?.owner !== target && hits(after, attacking, at, square),
          )
        )
          return false;
        const previous = at === to ? oldPiece : attacking;
        return (
          !previous ||
          !nearby.some(
            (square) =>
              board[square]?.owner !== target &&
              hits(board, previous, at === to ? from : at, square),
          )
        );
      };
      // 取った駒が王の隣にいた場合、そのマスを塞ぐ駒は飛車に限らない。
      const blockade = opened
        ? after.some((_, square) => newBlockade(square))
        : changed.some(newBlockade);
      if (blockade) reasons.push("blockade");
      if (reasons.length)
        relations.push({
          attacker: mover,
          target: targetSide,
          reasons,
          targetPieceIds: targetPieceIds.toSorted((a, b) => a - b),
          pendingSides: others[side]!,
        });
    }
    return (move.relations = relations);
  }

  private boardAfter({ from, to, piece }: FastMove): FlatBoard {
    const board = this.board.slice();
    if (from !== noSquare) board[from] = null;
    board[to] = piece;
    return board;
  }

  private moved(move: FastMove, checks: number): FastPosition {
    const { state } = this;
    const { from, piece, captured } = move;
    const side = piece.side;
    const drop = from === noSquare;
    let hands = state.hands;
    const kind = (drop ? piece.kind : captured?.kind) as HandPieceKind | undefined;
    if (kind)
      hands = { ...hands, [side]: { ...hands[side], [kind]: hands[side][kind] + (drop ? -1 : 1) } };
    return new FastPosition(
      {
        ...this.metadata,
        hands,
        nextPieceId: state.nextPieceId + Number(drop),
        moveNumber: state.moveNumber + 1,
        lastMove: { side, action: actionOf(move), piece, captured },
      },
      this.work,
      this.boardAfter(move),
      this.kingsAfter(move),
      checks,
    );
  }

  isMateAfter(move: FastMove, side: number): boolean {
    const checks = this.checksAfter(move);
    // 詰みの集合は脱落者の利きを消す前に、通常の応手だけで判定する。
    return (
      Boolean(checks & (1 << side)) && this.moved(move, checks).ordinary(side).next().done === true
    );
  }

  advance(move: FastMove): FastPosition {
    this.work.spend(2);
    const next = this.moved(move, this.checksAfter(move));
    const side = move.piece.side;
    const attackRelations: AttackRelation[] = [];
    let recaptureSquares = noRecaptures as FourShogiState["recaptureSquares"];
    if (
      this.active === 15 &&
      this.state.mode === "singles" &&
      this.state.threePlayerAttackProhibited
    ) {
      const relations = this.classify(move.piece.owner, move, next.board);
      for (const relation of this.state.attackRelations) {
        const pendingSides = relation.pendingSides.filter((candidate) => candidate !== side);
        if (
          pendingSides.length &&
          !relations.some(
            (entry) => entry.attacker === relation.attacker && entry.target === relation.target,
          )
        )
          attackRelations.push({ ...relation, pendingSides });
      }
      attackRelations.push(...relations);
      recaptureSquares = { ...this.state.recaptureSquares, [side]: [] };
      if (move.captured) {
        const target = move.captured.side;
        if (!recaptureSquares[target].some((square) => indexOf(square) === move.to))
          recaptureSquares = {
            ...recaptureSquares,
            [target]: [...recaptureSquares[target], squares[move.to]!],
          };
      }
    }
    next.metadata = { ...next.metadata, attackRelations, recaptureSquares };
    next.settle(move.piece.owner);
    return next;
  }

  private eliminate(eliminated: readonly Side[], reason: "checkmate" | "no_legal_actions") {
    this.metadata = finishIfEliminated(eliminateBatch(this.metadata, eliminated, reason));
    for (const side of eliminated) this.active &= ~(1 << sides.indexOf(side));
    this.enemies = enemyMasks(this.state.mode, this.active);
    this.checks = checkMask(this.board, this.kings, this.enemies, this.active);
  }

  private settle(previous: number) {
    this.metadata = finishIfEliminated(this.metadata);
    if (this.state.status === "finished") return;
    if (this.checks) {
      const mated = sides.filter(
        (_, side) => this.checks & (1 << side) && this.ordinary(side).next().done,
      );
      if (mated.length) this.eliminate(mated, "checkmate");
    }
    while (this.metadata.status === "playing") {
      const eligible = this.checks || this.active;
      let selected = (previous + 1) % 4;
      while (!(eligible & (1 << selected))) selected = (selected + 1) % 4;
      const turn = sides[selected]!;
      this.metadata = { ...this.metadata, turn };
      if (this.hasLegalMove(selected)) {
        this.metadata = finishIfDrawAgreed(this.metadata);
        return;
      }
      this.legal = undefined;
      this.eliminate([turn], "no_legal_actions");
      previous = selected;
    }
  }

  toState(): FourShogiState {
    const board = Array.from({ length: 9 }, (_, y) =>
      this.board.slice(y * 9, y * 9 + 9).map(stripPiece),
    );
    const { lastMove } = this.state;
    return {
      ...this.metadata,
      board,
      repetitions: {},
      lastMove: lastMove && {
        ...lastMove,
        piece: stripPiece(lastMove.piece)!,
        captured: stripPiece(lastMove.captured),
      },
    };
  }
}

function stripPiece(piece: FourShogiState["board"][number][number]) {
  if (!piece) return null;
  const { id, side, kind, promoted } = piece;
  return { id, side, kind, promoted };
}
