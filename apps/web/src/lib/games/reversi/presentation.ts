import type { CpuLevels, ReversiEnd, ReversiOutcomeDetail } from "@tetraboard/reversi";
import type { RoomSnapshot } from "@tetraboard/realtime-api";
import type { GameView } from "#lib/room/game-view.ts";
import { cpuOptions as optionsForLevels, forfeitCopy } from "../shared/presentation";

export const shape = {
  title: "リバーシ",
  seatCount: 2,
  panel: false,
  icon: ["#1f8a70", "#176b57", "#fbfbf7"],
} as const;

export const cpuOptions = optionsForLevels([1, 2, 3] satisfies CpuLevels);

export function orderSeats(black: number | null, ownSeat: number | null) {
  const near = black === null ? 0 : (ownSeat ?? black);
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
        if (name) return `相手が抜けたため、${name}さんの勝ちです。`;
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
