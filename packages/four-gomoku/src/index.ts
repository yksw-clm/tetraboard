export { colors, teamForColor, type Color } from "./colors.ts";
export {
  fourGomoku,
  legalMoves,
  activeSeats,
  type EndReason,
  type StandingReason,
  type Standing,
  type FourGomokuAction,
  type FourGomokuState,
  type FourGomokuEvent,
  type FourGomokuRejection,
  type FourGomokuView,
  type FourGomokuOutcomeDetail,
} from "./game.ts";
export type { Board, Square } from "@tetraboard/gomoku";
export type { FourGomokuSettings } from "./settings.ts";
export type { CpuLevels, CpuLevel } from "./cpu/choose.ts";
