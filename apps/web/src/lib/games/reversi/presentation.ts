import { automaticEvents } from "@tetraboard/reversi/replay";
import type { ResultSummary } from "../shared/result-text";
import type { ReversiEvent, ReversiView } from "@tetraboard/reversi";
import { colorNames } from "@tetraboard/stone-ui/colors";
import type { DescribeStep } from "#lib/replay/moves.ts";
import { stoneMoveLabel } from "../shared/move-label";
import type { CpuLevels, ReversiOutcomeDetail } from "@tetraboard/reversi";
import type { RoomSnapshot } from "@tetraboard/realtime-api";
import type { GameView } from "#lib/room/game-view.ts";
import { waitingSeats, cpuOptions as optionsForLevels, forfeitNotes } from "../shared/presentation";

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

const reasons = {
  board_full: "盤が埋まりました。石の多いほうの勝ちです。",
  all_passed: "2 人とも置けなくなりました。石の多いほうの勝ちです。",
  last_player: "対局者が抜けたため、勝ちが決まりました。",
};

const drawReasons = {
  board_full: "盤が埋まりました。石の数が同じで引き分けです。",
  all_passed: "2 人とも置けなくなりました。石の数が同じで引き分けです。",
};

export function describeResult(
  outcome: NonNullable<RoomSnapshot["outcome"]>,
): NonNullable<GameView["result"]> {
  const { reason, stones, eliminations } = outcome.detail as ReversiOutcomeDetail;
  const draw = outcome.placements.every(({ rank }) => rank === outcome.placements[0]?.rank);
  const winner = outcome.placements.find(({ rank }) => rank === 1);
  const fallback = reasons[reason];
  let summary: ResultSummary = { kind: "neutral", text: fallback };
  if (reason === "last_player") {
    const elimination = eliminations?.[0];
    const loser = elimination?.seat ?? outcome.placements.find(({ rank }) => rank === 2)?.seat;
    if (winner && loser !== undefined) {
      summary = {
        kind: "loss",
        cause: elimination?.reason ?? "dropped",
        loser,
        winner: { seat: winner.seat },
        fallback,
      };
    }
  } else if (draw) {
    summary = { kind: "neutral", text: drawReasons[reason] };
  } else if (winner) {
    const cause = reason === "board_full" ? "board_full_stones" : "all_passed_stones";
    summary = { kind: "win", cause, winner: { seat: winner.seat }, fallback };
  }
  return {
    summary,
    stats: new Map(stones.map((count, seat) => [seat, `${count} 石`])),
    notes: forfeitNotes(eliminations),
    draw,
  };
}

export function isAutomaticEvent(event: { type: string }): boolean {
  return automaticEvents.includes(event.type);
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
