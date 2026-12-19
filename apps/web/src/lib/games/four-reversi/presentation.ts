import type { Color, EndReason, FourReversiOutcomeDetail } from "@tetraboard/four-reversi";
import type { RoomSnapshot } from "@tetraboard/realtime-api";
import type { GameView } from "#lib/room/game-view.ts";
import { cpuOptions as optionsForLevels, forfeitCopy } from "../shared/presentation";

export const shape = {
  title: "四人リバーシ",
  seatCount: 4,
  panel: false,
  icon: ["#2e8a57", "#23714a", "#fbfbf7"],
} as const;

export const cpuOptions = optionsForLevels([1, 2, 3]);

const colorOrder = ["black", "white", "red", "blue"] as const;

export function orderSeats(colors: readonly Color[] | null, ownSeat: number | null) {
  const start = colorOrder.indexOf(colors?.[ownSeat ?? -1] ?? "black");
  return colorOrder.map((_, offset) =>
    colors ? colors.indexOf(colorOrder[(start + offset) % colorOrder.length]!) : offset,
  );
}

const reasons: Record<EndReason, string> = {
  board_full: "盤が埋まりました。",
  all_passed: "全員が置けなくなりました。",
  last_player: "最後の 1 人が決まりました。",
  team_eliminated: "相手チームが脱落しました。",
};

export function describeResult(
  outcome: NonNullable<RoomSnapshot["outcome"]>,
): NonNullable<GameView["result"]> {
  const { mode, reason, stones, eliminations } = outcome.detail as FourReversiOutcomeDetail;
  const stats = new Map<number, string>();
  for (const [seat, count] of stones.entries()) {
    if (count !== null) stats.set(seat, `${count} 石`);
  }
  const teams =
    mode === "doubles"
      ? new Map(
          ["黒・赤", "白・青"].map((label, id) => {
            const total = outcome.placements
              .filter(({ team }) => team === id)
              .reduce((sum, { seat }) => sum + (stones[seat] ?? 0), 0);
            return [id, { label, stat: `${total} 石` }];
          }),
        )
      : undefined;
  return {
    reason: (seatName) => {
      if (reason === "last_player") {
        const winner = outcome.placements.find(({ rank }) => rank === 1);
        const name = winner && seatName(winner.seat);
        if (name) return `最後の 1 人になったため、${name}さんの勝ちです。`;
      }
      if (reason === "board_full" || reason === "all_passed") {
        const scoring =
          mode === "doubles"
            ? "チームの石の合計で勝ち負けが決まります。"
            : "石の多い順に順位が決まります。";
        return reasons[reason] + scoring;
      }
      return reasons[reason];
    },
    notes: new Map(
      eliminations.map(({ seat, reason: forfeit }) => [seat, forfeitCopy[forfeit].label]),
    ),
    stats,
    teams,
    draw: outcome.placements.every(({ rank }) => rank === outcome.placements[0]?.rank),
  };
}
