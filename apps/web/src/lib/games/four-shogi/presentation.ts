import type { ResultSummary } from "../shared/result-text";
import type { FourShogiEvent } from "@tetraboard/four-shogi";
import type { DescribeStep } from "#lib/replay/moves.ts";
import { forfeitLabel } from "../shared/move-label";
import { describeShogiMove } from "../shared/shogi-move-label";
import type { RoomSnapshot } from "@tetraboard/realtime-api";
import type {
  CpuLevels,
  FourShogiView,
  Position,
  Side,
  FourShogiOutcomeDetail,
} from "@tetraboard/four-shogi";
import type { GameEntry, GameView } from "#lib/room/game-view.ts";
import { cpuOptions as optionsForLevels, forfeitCopy, waitingSeats } from "../shared/presentation";

export const sides: readonly Side[] = ["south", "west", "north", "east"];
export const shape = {
  title: "四人将棋",
  seatCount: 4,
  panel: true,
  layoutClass: "shogi-layout",
  icon: ["var(--c-wood)", "var(--c-wood-dark)", "var(--c-piece)"],
} satisfies GameEntry["shape"];
export const directions: Record<Side, string> = {
  south: "南",
  west: "西",
  north: "北",
  east: "東",
};
export const cpuOptions = optionsForLevels([1, 2, 3] satisfies CpuLevels);
export const pieceNames: Record<string, string> = {
  king: "王",
  rook: "飛車",
  gold: "金",
  silver: "銀",
  pawn: "歩",
};
export function orderSeats(assigned: readonly Side[] | null, ownSeat: number | null) {
  if (!assigned) return waitingSeats(shape.seatCount, ownSeat);
  const start = sides.indexOf(assigned[ownSeat ?? -1] ?? "south");
  return sides.map((_, offset) => assigned.indexOf(sides[(start + offset) % sides.length]!));
}

export function rotate({ x, y }: Position, viewer: Side): Position {
  switch (viewer) {
    case "south":
      return { x, y };
    case "west":
      return { x: y, y: 8 - x };
    case "north":
      return { x: 8 - x, y: 8 - y };
    case "east":
      return { x: 8 - y, y: x };
  }
}
export function unrotate(position: Position, viewer: Side): Position {
  return rotate(position, sides[(4 - sides.indexOf(viewer)) % 4]!);
}
export function pieceAngle(side: Side, viewer: Side) {
  return ((sides.indexOf(side) - sides.indexOf(viewer) + 4) % 4) * 90;
}
export function sameSquare(a: Position, b: Position) {
  return a.x === b.x && a.y === b.y;
}
export type Play = FourShogiView["legalActions"][number];
export type Selection = { from: Position } | { piece: string };
export function selectedActions(actions: readonly Play[], selection: Selection | undefined) {
  if (!selection) return [];
  return actions.filter((action) =>
    action.type === "move"
      ? "from" in selection && sameSquare(selection.from, action.from)
      : "piece" in selection && selection.piece === action.piece,
  );
}

export const eliminationCopy: Record<
  FourShogiOutcomeDetail["eliminations"][number]["reason"],
  { label: string; message: string }
> = {
  ...forfeitCopy,
  checkmate: { label: "詰み", message: "詰みになりました" },
  no_legal_actions: { label: "合法手なし", message: "合法手がなくなりました" },
};
const reasons = {
  last_player: "最後の 1 人が決まりました。",
  no_survivors: "全員が脱落しました。",
  no_humans: "人間のプレイヤーがいなくなったため終局しました。",
  repetition: "千日手で引き分けです。",
  agreement: "合意により引き分けです。",
  team_eliminated: "チームが脱落しました。",
  simultaneous_mate: "両チームが同時に詰みました。",
};

export function describeResult(
  outcome: NonNullable<RoomSnapshot["outcome"]>,
  assigned: readonly Side[] | null,
): NonNullable<GameView["result"]> {
  const detail = outcome.detail as FourShogiOutcomeDetail;
  const winners = outcome.placements.filter(({ rank }) => rank === 1);
  const [first] = winners;
  const fallback = reasons[detail.reason];
  let summary: ResultSummary = { kind: "neutral", text: fallback };
  if (detail.reason === "last_player" && first) {
    summary = { kind: "win", cause: detail.reason, winner: { seat: first.seat }, fallback };
  }
  if (detail.reason === "team_eliminated" && assigned) {
    const elimination = detail.eliminations[0];
    const winningSeats = winners.map(({ seat }) => seat);
    // 規則の teamForSide で決まった勝ちチームの席から、南・西・北・東の順に方角の名前を並べる。
    const team = sides
      .filter((side) => winningSeats.includes(assigned.indexOf(side)))
      .map((side) => directions[side])
      .join("・");
    if (elimination && team) {
      const winner = { team, seats: winningSeats };
      summary = {
        kind: "loss",
        cause: elimination.reason,
        loser: elimination.seat,
        winner,
        fallback,
      };
    }
  }
  return {
    summary,
    draw:
      detail.reason === "repetition" ||
      detail.reason === "agreement" ||
      detail.reason === "simultaneous_mate",
    notes: new Map(
      detail.eliminations.map(({ seat, reason }) => [seat, eliminationCopy[reason].label]),
    ),
  };
}

// 自動の脱落は着手や脱落の出来事の eliminated に含まれる。
export function isAutomaticEvent(_event: { type: string }): boolean {
  return false;
}

export const describeStep: DescribeStep<FourShogiEvent, FourShogiView> = ({
  events: [event],
  before,
}) => {
  if (!event || event.type === "started") throw new Error("手の出来事が正しくありません");
  if (event.type === "legacyEnded") return { mark: "", text: reasons[event.reason], move: false };
  const side = before.sides?.[event.seat];
  if (!side) throw new Error("席に方角が割り当てられていません");
  const mark = directions[side];
  if (event.type === "drawProposal") {
    const text = !event.proposed
      ? "引き分けの提案の取り消し"
      : before.drawProposals.some((proposer) => proposer !== side)
        ? "引き分けに同意"
        : "引き分けの提案";
    return { mark, text, move: false };
  }

  const notes = event.eliminated.map(({ seat, reason }) => {
    const eliminatedSide = before.sides?.[seat];
    if (!eliminatedSide) throw new Error("脱落した席に方角が割り当てられていません");
    return `${directions[eliminatedSide]}が${reason === "checkmate" ? "詰み" : "合法手なし"}`;
  });
  const note = notes.length ? notes.join("・") : undefined;
  return event.type === "played"
    ? { mark, text: describeShogiMove(event.action, before, side, true), move: true, note }
    : { mark, text: forfeitLabel(event.reason), move: false, note };
};
