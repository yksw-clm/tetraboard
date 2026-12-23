import { replay } from "../../../../packages/game-core/src/index.ts";
import { reversi, type ReversiEvent } from "../../../../packages/reversi/src/index.ts";
import { object, type Row } from "../jsonl.ts";
import { readBoard, readReversiEvent } from "./match-input.ts";
import type { ReadGame } from "./matches.ts";

const color = (value: unknown): value is "black" | "white" =>
  value === "black" || value === "white";
export function ratedReversi({ rating }: Row): boolean {
  return object(rating) && (rating.kind === "human" || rating.kind === "cpu");
}

export const readReversi: ReadGame = (record, initial, events, players, at) => {
  const { game, settings } = record;
  const black = players.find((p) => p.color === "black")?.seat;
  if (players.length !== 2 || black === undefined || players[1 - black]?.color !== "white")
    return "seats";
  const initialBoard = readBoard(initial.board, 8, color);
  if (initial.status !== "playing" || !color(initial.turn) || !initialBoard) return "initial";
  if (!object(game) || game.status !== "finished" || !object(game.result)) return "result";
  const finalBoard = readBoard(game.board, 8, color);
  if (!finalBoard) return "result";
  const { winner, reason, stoneCounts } = game.result;
  if (
    (winner !== null && !color(winner)) ||
    (reason !== "board_full" && reason !== "all_passed" && reason !== "last_player") ||
    !object(stoneCounts) ||
    ![stoneCounts.black, stoneCounts.white].every(
      (n) => typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= 64,
    )
  )
    return "result";
  const clock = object(settings) ? settings.timeControl : undefined;
  const parsed =
    clock === undefined
      ? reversi.defaultSettings
      : reversi.parseSettings({
          timeControl: object(clock) && { mainMs: clock.mainTimeMs, byoyomiMs: clock.byoyomiMs },
        });
  if (!parsed) return "settings";
  const actions = events.map((event) => readReversiEvent(event, color, 8, 2));
  if (!actions.every((action) => action !== null)) return "event";
  const side = (seat: number | null) => (seat === null ? null : seat === black ? "black" : "white");
  const sameBoard = (cells: readonly (number | null)[], saved: unknown[]) =>
    saved.every((cell, i) => cell === side(cells[i] ?? null));

  return () => {
    const ctx = { now: at, random: () => 0 };
    const rebuilt: ReversiEvent[] = [{ type: "started", at, black }];
    let state = reversi.apply(reversi.initialState(parsed, 2), rebuilt[0]!);
    if (initial.turn !== "black" || !sameBoard(state.board, initialBoard)) return "initial_board";
    for (const action of actions) {
      const seat = action.side === "black" ? black : 1 - black;
      let generated: readonly ReversiEvent[];
      if (action.type === "place") {
        const decision = reversi.decide(
          state,
          seat,
          { type: "place", x: action.x, y: action.y },
          ctx,
        );
        if (!decision.ok) return "rejected";
        generated = decision.events;
      } else {
        generated = reversi.forfeit(state, seat, action.reason, ctx);
      }
      if (generated.length === 0) return "rejected";
      const passes = generated.flatMap((event) =>
        event.type === "passed" ? [side(event.seat)] : [],
      );
      if (
        generated.length !== 1 + action.passedColors.length ||
        passes.some((pass, i) => pass !== action.passedColors[i]) ||
        passes.length !== action.passedColors.length
      )
        return "auto_events";
      for (const event of generated) state = reversi.apply(state, event);
      rebuilt.push(...generated);
    }
    const result = reversi.outcome(state);
    if (!result) return "not_finished";
    if (!sameBoard(state.board, finalBoard)) return "final_board";
    if (
      result.detail.reason !== reason ||
      result.detail.stones[black] !== stoneCounts.black ||
      result.detail.stones[1 - black] !== stoneCounts.white ||
      result.placements.some(
        ({ seat, rank }) => rank !== (winner === null || winner === side(seat) ? 1 : 2),
      )
    )
      return "result";
    const kifu = {
      gameId: reversi.id,
      rulesVersion: reversi.rulesVersion,
      seatCount: 2,
      settings: parsed,
      events: rebuilt,
    };
    if (JSON.stringify(replay(reversi, kifu)) !== JSON.stringify(state)) return "replay";
    return {
      ...kifu,
      outcome: result,
      turnOrder: reversi.turnOrder?.(state) ?? null,
      knockouts: null,
    };
  };
};
