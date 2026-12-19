export { fourReversi } from "./game.ts";
export type {
  Color,
  EndReason,
  FourReversiAction,
  FourReversiElimination,
  FourReversiEnd,
  FourReversiEvent,
  FourReversiOutcomeDetail,
  FourReversiRejection,
  FourReversiSettings,
  FourReversiState,
  FourReversiView,
} from "./game.ts";
export { SIZE, initialBoard, legalMoves, type Board, type Cell, type Square } from "./board.ts";
export { colors, teamForColor } from "./turn.ts";
export type { CpuLevel, CpuLevels } from "./cpu/choose.ts";
