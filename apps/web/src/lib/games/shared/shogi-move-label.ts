import { shogiMoveNotation, type NotationMove } from "@tetraboard/shogi-ui/notation";

type NotationInput = Parameters<typeof shogiMoveNotation>[0];

export function describeShogiMove(
  action: NotationInput["action"],
  before: {
    board: readonly (readonly (NotationMove["piece"] | null)[])[];
    legalActions: readonly NotationInput["action"][];
    lastMove: { action: NotationInput["action"] } | null;
  },
  side: NotationInput["side"],
  allowDragonStraight = false,
) {
  const piece = action.type === "move" ? before.board[action.from.y]?.[action.from.x] : null;
  const legalMoves: NotationMove[] = [];
  if (action.type === "move") {
    for (const candidate of before.legalActions) {
      if (
        candidate.type !== "move" ||
        candidate.to.x !== action.to.x ||
        candidate.to.y !== action.to.y
      )
        continue;
      const candidatePiece = before.board[candidate.from.y]?.[candidate.from.x];
      if (candidatePiece) legalMoves.push({ action: candidate, piece: candidatePiece });
    }
  }

  return shogiMoveNotation({
    action,
    piece: piece ?? undefined,
    legalMoves,
    previousDestination: before.lastMove?.action.to ?? null,
    side,
    allowDragonStraight,
  });
}
