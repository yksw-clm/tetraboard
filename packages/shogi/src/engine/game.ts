import { createInitialBoard, emptyHands, isInCheck } from "./board.ts";
import { getOrdinaryMoves, hasOrdinaryMove, validateOrdinaryAction } from "./moves.ts";
import {
  handPieceKinds,
  otherSide,
  type ApplyActionResult,
  type ExternalEliminationReason,
  type ShogiAction,
  type ShogiState,
  type Side,
} from "./types.ts";
import { defeat } from "./results.ts";
import { recordPosition } from "./repetition.ts";
import { settleMoveLimit } from "./adjudication.ts";
export function createInitialState(): ShogiState {
  return recordPosition({
    ...createInitialBoard(),
    hands: emptyHands(),
    status: "playing",
    turn: "south",
    result: null,
    eliminations: [],
    drawProposals: [],
    moveNumber: 0,
    lastMove: null,
    repetitions: {},
    nonChecks: { south: 0, north: 0 },
  });
}
export function getLegalActionsForSide(state: ShogiState, side: Side): ShogiAction[] {
  return getOrdinaryMoves(state, side).map((m) => m.action);
}
export function getLegalActions(state: ShogiState): ShogiAction[] {
  return state.status === "finished" ? [] : getLegalActionsForSide(state, state.turn);
}
export function applyAction(state: ShogiState, side: Side, action: ShogiAction): ApplyActionResult {
  if (state.status === "finished") return { ok: false, reason: "game_finished" };
  if (state.turn !== side) return { ok: false, reason: "not_your_turn" };
  if (
    !action ||
    (action.type === "movePiece"
      ? typeof action.promote !== "boolean"
      : action.type !== "dropPiece" || !handPieceKinds.includes(action.pieceKind))
  )
    return { ok: false, reason: "invalid_action" };
  const move = validateOrdinaryAction(state, side, action);
  if (!move.ok) return move;
  const next: ShogiState = {
    ...move.move.state,
    status: "playing",
    result: null,
    turn: otherSide(side),
    moveNumber: state.moveNumber + 1,
    lastMove: { side, action, piece: move.move.piece, captured: move.move.captured },
    drawProposals: [],
    nonChecks: {
      ...state.nonChecks,
      [side]: state.nonChecks[side] + (isInCheck(move.move.state, otherSide(side)) ? 0 : 1),
    },
  };
  const settled = hasOrdinaryMove(next, otherSide(side))
    ? next
    : defeat(
        next,
        otherSide(side),
        isInCheck(next, otherSide(side)) ? "checkmate" : "no_legal_actions",
      );
  const final = settleMoveLimit(recordPosition(settled));
  return {
    ok: true,
    state: final,
    captured: move.move.captured,
    eliminations: final.eliminations,
  };
}
export function eliminateSide(
  state: ShogiState,
  side: Side,
  reason: ExternalEliminationReason,
): ApplyActionResult {
  if (state.status === "finished") return { ok: false, reason: "game_finished" };
  if (reason === "resigned" && state.turn !== side) return { ok: false, reason: "not_your_turn" };
  const next = defeat(state, side, reason);
  return { ok: true, state: next, captured: null, eliminations: next.eliminations };
}
