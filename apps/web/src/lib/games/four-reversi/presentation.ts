import { automaticEvents } from "@tetraboard/four-reversi/replay";
import type { ResultSummary } from "../shared/result-text";
import type { FourReversiEvent, FourReversiView } from "@tetraboard/four-reversi";
import type { DescribeStep } from "#lib/replay/moves.ts";
import { stoneMoveLabel } from "../shared/move-label";
import {
  colors as colorOrder,
  teamForColor,
  type Color,
  type FourReversiOutcomeDetail,
} from "@tetraboard/four-reversi";
import { colorNames } from "@tetraboard/stone-ui/colors";
import type { RoomSnapshot } from "@tetraboard/realtime-api";
import type { GameView } from "#lib/room/game-view.ts";
import { waitingSeats, cpuOptions as optionsForLevels, forfeitNotes } from "../shared/presentation";

export const shape = {
  title: "四人リバーシ",
  seatCount: 4,
  panel: false,
  icon: ["#2e8a57", "#23714a", "#fbfbf7"],
} as const;

export const cpuOptions = optionsForLevels([1, 2, 3]);

export function orderSeats(colors: readonly Color[] | null, ownSeat: number | null) {
  if (!colors) return waitingSeats(shape.seatCount, ownSeat);
  const start = colorOrder.indexOf(colors[ownSeat ?? -1] ?? "black");
  return colorOrder.map((_, offset) =>
    colors.indexOf(colorOrder[(start + offset) % colorOrder.length]!),
  );
}

// チームの番号と見出し（ダブルスで組む色の名前を手番の順に並べる）は、規則の teamForColor から作る。
const teamIds = [...new Set(colorOrder.map((color) => teamForColor[color]))];
const teamLabel = (team: number) =>
  colorOrder
    .filter((color) => teamForColor[color] === team)
    .map((color) => colorNames[color])
    .join("・");

const reasons = {
  board_full: "盤が埋まりました。",
  all_passed: "全員が置けなくなりました。",
  last_player: "最後の 1 人が決まりました。",
  team_eliminated: "チームが脱落しました。",
};

const scoringReasons = {
  singles: "石の多い順に順位が決まります。",
  doubles: "チームの石の合計で勝ち負けが決まります。",
};

export function describeResult(
  outcome: NonNullable<RoomSnapshot["outcome"]>,
): NonNullable<GameView["result"]> {
  const { mode, reason, stones, eliminations } = outcome.detail as FourReversiOutcomeDetail;
  const showStoneCounts = mode !== "doubles" || reason !== "team_eliminated";
  const stats = showStoneCounts ? new Map<number, string>() : undefined;
  if (stats) {
    for (const [seat, count] of stones.entries()) {
      if (count !== null) stats.set(seat, `${count} 石`);
    }
  }
  const teams =
    mode === "doubles"
      ? new Map(
          teamIds.map((id) => {
            const label = teamLabel(id);
            if (!showStoneCounts) return [id, { label }];
            const total = outcome.placements
              .filter(({ team }) => team === id)
              .reduce((sum, { seat }) => sum + (stones[seat] ?? 0), 0);
            return [id, { label, stat: `${total} 石` }];
          }),
        )
      : undefined;
  const winners = outcome.placements.filter(({ rank }) => rank === 1);
  const [first] = winners;
  const fallback = reasons[reason];
  let summary: ResultSummary = { kind: "neutral", text: fallback };
  if (reason === "board_full" || reason === "all_passed") {
    summary = { kind: "neutral", text: fallback + scoringReasons[mode] };
  } else if (reason === "last_player" && first) {
    summary = { kind: "win", cause: reason, winner: { seat: first.seat }, fallback };
  } else if (reason === "team_eliminated" && first?.team !== undefined) {
    const elimination = eliminations?.[0];
    if (elimination) {
      const winner = { team: teamLabel(first.team), seats: winners.map(({ seat }) => seat) };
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
    notes: forfeitNotes(eliminations),
    stats,
    teams,
    draw: outcome.placements.every(({ rank }) => rank === outcome.placements[0]?.rank),
  };
}

export function isAutomaticEvent(event: { type: string }): boolean {
  return automaticEvents.includes(event.type);
}

export const describeStep: DescribeStep<FourReversiEvent, FourReversiView> = ({
  events: [event, ...automatic],
  before,
}) => {
  if (event?.type !== "placed" && event?.type !== "forfeited")
    throw new Error("手の出来事が正しくありません");
  const mark = (seat: number) => {
    const color = before.colors?.[seat];
    if (!color) throw new Error("席に色が割り当てられていません");
    return colorNames[color];
  };
  const notes = automatic.flatMap((entry) =>
    entry.type === "passed" ? [`${mark(entry.seat)}パス`] : [],
  );
  return stoneMoveLabel(event, mark(event.seat), notes);
};
