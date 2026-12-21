import type { ReversiEvent, ReversiView } from "@tetraboard/reversi";
import { colorNames } from "@tetraboard/stone-ui/colors";
import type { DescribeStep } from "#lib/replay/moves.ts";
import { stoneMoveLabel } from "../shared/move-label";
import type { CpuLevels, ReversiEnd, ReversiOutcomeDetail } from "@tetraboard/reversi";
import type { RoomSnapshot } from "@tetraboard/realtime-api";
import type { GameView } from "#lib/room/game-view.ts";
import {
  waitingSeats,
  cpuOptions as optionsForLevels,
  forfeitCopy,
  forfeitWinText,
} from "../shared/presentation";

export const shape = {
  title: "リバーシ",
  seatCount: 2,
  panel: false,
  icon: ["#1f8a70", "#176b57", "#fbfbf7"],
} as const;

export const cpuOptions = optionsForLevels([1, 2, 3] satisfies CpuLevels);

export function orderSeats(black: number | null, ownSeat: number | null) {
  if (black === null) return waitingSeats(shape.seatCount, ownSeat);
  const near = ownSeat ?? black;
  return [near, 1 - near];
}

const reasons: Record<ReversiEnd["reason"], string> = {
  board_full: "盤が埋まりました。石の多いほうの勝ちです。",
  all_passed: "2 人とも置けなくなりました。石の多いほうの勝ちです。",
  last_player: "相手が抜けたため、勝ちが決まりました。",
};

export function describeResult(
  outcome: NonNullable<RoomSnapshot["outcome"]>,
  end: ReversiEnd | null,
): NonNullable<GameView["result"]> {
  const { reason, stones } = outcome.detail as ReversiOutcomeDetail;
  return {
    reason: (seatName) => {
      if (reason === "last_player") {
        const winner = outcome.placements.find(({ rank }) => rank === 1);
        const name = winner && seatName(winner.seat);
        if (name)
          return forfeitWinText(end?.reason === "last_player" ? end.forfeit : undefined, name);
      }
      return reasons[reason];
    },
    stats: new Map(stones.map((count, seat) => [seat, `${count} 石`])),
    notes: new Map(
      end?.reason === "last_player" ? [[end.loser, forfeitCopy[end.forfeit].label]] : [],
    ),
    draw: outcome.placements.every(({ rank }) => rank === outcome.placements[0]?.rank),
  };
}

export function isAutomaticEvent(event: { type: string }): boolean {
  return event.type === "passed";
}

export const describeStep: DescribeStep<ReversiEvent, ReversiView> = ({
  events: [event, ...automatic],
  before,
}) => {
  if (event?.type !== "placed" && event?.type !== "forfeited")
    throw new Error("手の出来事が正しくありません");
  if (before.black === null) throw new Error("黒の席が決まっていません");
  const mark = (seat: number) => colorNames[seat === before.black ? "black" : "white"];
  const notes = automatic.flatMap((entry) =>
    entry.type === "passed" ? [`${mark(entry.seat)}パス`] : [],
  );
  return stoneMoveLabel(event, mark(event.seat), notes);
};
