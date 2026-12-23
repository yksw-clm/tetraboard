export { countKnockouts, fourShogi } from "./game.ts";
export type {
  FourShogiAction,
  FourShogiEvent,
  FourShogiOutcomeDetail,
  FourShogiRejection,
  FourShogiSettings,
  FourShogiState,
  FourShogiView,
} from "./game.ts";
export type { HandPieceKind, PieceKind, Position, Side } from "./engine/types.ts";
export type { CpuLevel, CpuLevels } from "./cpu/choose.ts";
export { currentTactics, tactics, tacticsVersion, usedTactics } from "./tactics.ts";
export type { Tactic, TacticId, TacticPiece } from "./tactics.ts";
