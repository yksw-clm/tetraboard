import type { FourGomokuEvent, FourGomokuView } from "@tetraboard/four-gomoku";
import type { DescribeStep } from "#lib/replay/moves.ts";
import { stoneMoveLabel } from "../shared/move-label";
import {
  colors as colorOrder,
  teamForColor,
  type Color,
  type CpuLevels,
  type EndReason,
  type FourGomokuOutcomeDetail,
} from "@tetraboard/four-gomoku";
import { colorNames } from "@tetraboard/stone-ui/colors";
import type { RoomSnapshot } from "@tetraboard/realtime-api";
import type { GameView } from "#lib/room/game-view.ts";
import { waitingSeats, cpuOptions as optionsForLevels, forfeitCopy } from "../shared/presentation";

export const shape = {
  title: "四人五目並べ",
  seatCount: 4,
  panel: false,
  icon: ["#6d28d9", "#5b21b6", "#fbfbf7"],
} as const;

export const cpuOptions = optionsForLevels([1, 2, 3] satisfies CpuLevels);

export function orderSeats(colors: readonly Color[] | null, ownSeat: number | null) {
  if (!colors) return waitingSeats(shape.seatCount, ownSeat);
  const start = colorOrder.indexOf(colors[ownSeat ?? -1] ?? "black");
  return colorOrder.map((_, offset) =>
    colors.indexOf(colorOrder[(start + offset) % colorOrder.length]!),
  );
}

const teams = new Map(
  [...new Set(colorOrder.map((color) => teamForColor[color]))].map((id) => [
    id,
    {
      label: colorOrder
        .filter((color) => teamForColor[color] === id)
        .map((color) => colorNames[color])
        .join("・"),
    },
  ]),
);

const reasons: Record<EndReason, string> = {
  ranked: "順位がすべて決まりました。",
  last_player: "最後の 1 人が決まりました。",
  board_full: "盤が埋まりました。",
  five: "5 つ並びました。",
  team_eliminated: "相手チームが脱落しました。",
};

export function describeResult(
  outcome: NonNullable<RoomSnapshot["outcome"]>,
): NonNullable<GameView["result"]> {
  const { mode, reason, seatReasons } = outcome.detail as FourGomokuOutcomeDetail;
  const draw =
    reason === "board_full" &&
    outcome.placements.every(({ rank }) => rank === outcome.placements[0]?.rank);
  const notes = new Map<number, string>();
  for (const [seat, r] of seatReasons.entries()) {
    if (r === "five") notes.set(seat, "五連");
    else if (r === "board_full" && !draw) notes.set(seat, "引き分け");
    else if (r && r !== "last_player" && r !== "board_full") notes.set(seat, forfeitCopy[r].label);
  }
  return {
    reason: (seatName) => {
      if (reason === "last_player") {
        const winner = outcome.placements.find(({ rank }) => rank === 1);
        if (winner) {
          const name = seatName(winner.seat);
          if (name) {
            return seatReasons[winner.seat] === "last_player"
              ? `最後の 1 人になったため、${name}さんの勝ちです。`
              : `最後の 1 人が決まりました。${name}さんの勝ちです。`;
          }
        }
      }
      return reasons[reason];
    },
    notes,
    teams: mode === "doubles" ? teams : undefined,
    draw,
  };
}

// 終局は着手や脱落を当てたときに決まる。
export function isAutomaticEvent(_event: { type: string }): boolean {
  return false;
}

export const describeStep: DescribeStep<FourGomokuEvent, FourGomokuView> = ({
  events: [event],
  before,
}) => {
  if (event?.type !== "placed" && event?.type !== "forfeited")
    throw new Error("手の出来事が正しくありません");
  const mark = (seat: number) => {
    const color = before.colors?.[seat];
    if (!color) throw new Error("席に色が割り当てられていません");
    return colorNames[color];
  };

  return stoneMoveLabel(event, mark(event.seat), []);
};
