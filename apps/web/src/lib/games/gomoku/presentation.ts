import type { GomokuEvent, GomokuView } from "@tetraboard/gomoku";
import { colorNames } from "@tetraboard/stone-ui/colors";
import type { DescribeStep } from "#lib/replay/moves.ts";
import { stoneMoveLabel } from "../shared/move-label";
import type { CpuLevels, EndReason, GomokuEnd, GomokuOutcomeDetail } from "@tetraboard/gomoku";
import type { ForbiddenReason } from "@tetraboard/gomoku/forbidden";
import type { RoomSnapshot } from "@tetraboard/realtime-api";
import type { GameView } from "#lib/room/game-view.ts";
import {
  waitingSeats,
  cpuOptions as optionsForLevels,
  forfeitCopy,
  forfeitWinText,
} from "../shared/presentation";

export const shape = {
  title: "五目並べ",
  seatCount: 2,
  panel: false,
  icon: ["#8b6fd1", "#6b52a8", "#fbfbf7"],
} as const;

export const cpuOptions = optionsForLevels([1, 2, 3] satisfies CpuLevels);

export function orderSeats(black: number | null, ownSeat: number | null) {
  if (black === null) return waitingSeats(shape.seatCount, ownSeat);
  const near = ownSeat ?? black;
  return [near, 1 - near];
}

const forbiddenNames: Record<ForbiddenReason, string> = {
  double_three: "三三",
  double_four: "四四",
  overline: "長連",
};

export function forbiddenLabel(reasons: readonly ForbiddenReason[]) {
  return (Object.keys(forbiddenNames) as ForbiddenReason[])
    .filter((reason) => reasons.includes(reason))
    .map((reason) => forbiddenNames[reason])
    .join("・");
}

const reasons: Record<EndReason, string> = {
  five: "5 つ並びました。",
  board_full: "盤が埋まりました。引き分けです。",
  no_legal_moves: "黒の打てる点がなくなりました。白の勝ちです。",
  last_player: "相手が抜けたため、勝ちが決まりました。",
};

export function describeResult(
  outcome: NonNullable<RoomSnapshot["outcome"]>,
  end: GomokuEnd | null,
): NonNullable<GameView["result"]> {
  const { reason } = outcome.detail as GomokuOutcomeDetail;
  const winner = outcome.placements.find(({ rank }) => rank === 1);
  const notes = new Map<number, string>();
  if (end?.reason === "five") notes.set(end.winner, "五連");
  if (end?.reason === "last_player") notes.set(end.loser, forfeitCopy[end.forfeit].label);
  if (end?.reason === "no_legal_moves") notes.set(end.loser, "打てる点なし");
  return {
    reason: (seatName) => {
      const name = winner && reason !== "board_full" ? seatName(winner.seat) : undefined;
      if (reason === "five" && name) return `5 つ並びました。${name}さんの勝ちです。`;
      if (reason === "last_player" && name)
        return forfeitWinText(end?.reason === "last_player" ? end.forfeit : undefined, name);
      return reasons[reason];
    },
    notes,
    draw: reason === "board_full",
  };
}

export function isAutomaticEvent(event: { type: string }): boolean {
  return event.type === "blocked";
}

export const describeStep: DescribeStep<GomokuEvent, GomokuView> = ({
  events: [event, ...automatic],
  before,
}) => {
  if (event?.type !== "placed" && event?.type !== "forfeited")
    throw new Error("手の出来事が正しくありません");
  if (before.black === null) throw new Error("黒の席が決まっていません");
  const mark = (seat: number) => colorNames[seat === before.black ? "black" : "white"];
  const notes = automatic.flatMap((entry) =>
    entry.type === "blocked" ? [`${mark(entry.seat)}の打てる点なし`] : [],
  );
  return stoneMoveLabel(event, mark(event.seat), notes);
};
