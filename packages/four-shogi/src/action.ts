import type { FourShogiAction as EngineAction, HandPieceKind, Position } from "./engine/types.ts";

export type PlayAction =
  | Readonly<{ type: "move"; from: Position; to: Position; promote: boolean }>
  | Readonly<{ type: "drop"; piece: HandPieceKind; to: Position }>;

export function toEngine(action: PlayAction): EngineAction {
  return action.type === "move"
    ? { type: "movePiece", from: action.from, to: action.to, promote: action.promote }
    : { type: "dropPiece", pieceKind: action.piece, to: action.to };
}

export function fromEngine(action: EngineAction): PlayAction {
  return action.type === "movePiece"
    ? { type: "move", from: action.from, to: action.to, promote: action.promote }
    : { type: "drop", piece: action.pieceKind, to: action.to };
}
