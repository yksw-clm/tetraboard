export { reversi } from "./game.ts";
export type {
  EndReason,
  ReversiAction,
  ReversiEnd,
  ReversiEvent,
  ReversiOutcomeDetail,
  ReversiRejection,
  ReversiState,
  ReversiView,
} from "./game.ts";
export { SIZE, legalMoves, type Board, type Cell, type Square } from "./board.ts";
export type { CpuLevel, CpuLevels, CpuSearchConfig } from "./cpu/choose.ts";
export type { ReversiSettings } from "./settings.ts";
