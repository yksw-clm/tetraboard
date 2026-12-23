import { automaticEvents } from "@tetraboard/gomoku/replay";
import type { ResultSummary } from "../shared/result-text";
import type { GomokuEvent, GomokuView } from "@tetraboard/gomoku";
import { colorNames } from "@tetraboard/stone-ui/colors";
import type { DescribeStep } from "#lib/replay/moves.ts";
import { stoneMoveLabel } from "../shared/move-label";
import type { CpuLevels, GomokuOutcomeDetail } from "@tetraboard/gomoku";
import type { ForbiddenReason } from "@tetraboard/gomoku/forbidden";
import type { RoomSnapshot } from "@tetraboard/realtime-api";
import type { GameView } from "#lib/room/game-view.ts";
import { waitingSeats, cpuOptions as optionsForLevels, forfeitNotes } from "../shared/presentation";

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

export function forbiddenLabel(forbidden: readonly ForbiddenReason[]) {
  return (Object.keys(forbiddenNames) as ForbiddenReason[])
    .filter((reason) => forbidden.includes(reason))
    .map((reason) => forbiddenNames[reason])
    .join("・");
}

const reasons = {
  five: "5 つ並びました。",
  board_full: "盤が埋まりました。引き分けです。",
  no_legal_moves: "黒の打てる点がなくなりました。白の勝ちです。",
  last_player: "対局者が抜けたため、勝ちが決まりました。",
};

export function describeResult(
  outcome: NonNullable<RoomSnapshot["outcome"]>,
): NonNullable<GameView["result"]> {
  const { reason, eliminations } = outcome.detail as GomokuOutcomeDetail;
  const winner = outcome.placements.find(({ rank }) => rank === 1);
  const notes = forfeitNotes(eliminations);
  if (reason === "five" && winner) notes.set(winner.seat, "五連");
  const loser = outcome.placements.find(({ rank }) => rank === 2);
  if (reason === "no_legal_moves" && loser) notes.set(loser.seat, "打てる点なし");
  const fallback = reasons[reason];
  let summary: ResultSummary = { kind: "neutral", text: fallback };
  if (reason === "five" && winner) {
    summary = { kind: "win", cause: reason, winner: { seat: winner.seat }, fallback };
  }
  if ((reason === "last_player" || reason === "no_legal_moves") && winner) {
    const elimination = reason === "last_player" ? eliminations?.[0] : undefined;
    const losingSeat = elimination?.seat ?? loser?.seat;
    if (losingSeat !== undefined) {
      const cause = reason === "last_player" ? (elimination?.reason ?? "dropped") : reason;
      summary = { kind: "loss", cause, loser: losingSeat, winner: { seat: winner.seat }, fallback };
    }
  }
  return {
    summary,
    notes,
    draw: reason === "board_full",
  };
}

export function isAutomaticEvent(event: { type: string }): boolean {
  return automaticEvents.includes(event.type);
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
