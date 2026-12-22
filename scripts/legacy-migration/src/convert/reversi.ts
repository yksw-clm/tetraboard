import { replay, type ForfeitReason } from "../../../../packages/game-core/src/index.ts";
import { reversi, type ReversiEvent } from "../../../../packages/reversi/src/index.ts";
import { object, type Row } from "../jsonl.ts";
import type { ReadGame } from "./matches.ts";

const color = (value: unknown): value is "black" | "white" =>
  value === "black" || value === "white";
const board = (value: unknown): value is ("black" | "white" | null)[][] =>
  Array.isArray(value) &&
  value.length === 8 &&
  value.every(
    (row) =>
      Array.isArray(row) && row.length === 8 && row.every((cell) => cell === null || color(cell)),
  );
const coordinate = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 && value < 8;
const reasons: readonly ForfeitReason[] = ["resigned", "left", "timeout", "disconnected"];

function readEvent(value: Row) {
  const { type, color: side, passedColors, position, reason } = value;
  if (
    !color(side) ||
    !Array.isArray(passedColors) ||
    passedColors.length > 2 ||
    !passedColors.every(color)
  )
    return null;
  if (type === "place" && object(position) && coordinate(position.x) && coordinate(position.y))
    return { type, side, passedColors, x: position.x, y: position.y } as const;
  if (type === "eliminate" && reasons.includes(reason as ForfeitReason))
    return { type, side, passedColors, reason: reason as ForfeitReason } as const;
  return null;
}

export function ratedReversi({ rating }: Row): boolean {
  return object(rating) && (rating.kind === "human" || rating.kind === "cpu");
}

export const readReversi: ReadGame = (record, initial, events, players, at) => {
  const { game, settings } = record;
  const black = players.find((p) => p.color === "black")?.seat;
  if (
    players.length !== 2 ||
    black === undefined ||
    players[1 - black]?.color !== "white" ||
    initial.status !== "playing" ||
    !color(initial.turn) ||
    !board(initial.board) ||
    !object(game) ||
    game.status !== "finished" ||
    !board(game.board) ||
    !object(game.result)
  )
    return null;
  const { winner, reason, stoneCounts } = game.result;
  if (
    (winner !== null && !color(winner)) ||
    (reason !== "board_full" && reason !== "all_passed" && reason !== "last_player") ||
    !object(stoneCounts) ||
    ![stoneCounts.black, stoneCounts.white].every(
      (n) => typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= 64,
    )
  )
    return null;
  const clock = object(settings) ? settings.timeControl : undefined;
  const parsed =
    clock === undefined
      ? reversi.defaultSettings
      : reversi.parseSettings({
          timeControl: object(clock) && { mainMs: clock.mainTimeMs, byoyomiMs: clock.byoyomiMs },
        });
  if (!parsed) return null;
  const actions = events.map(readEvent);
  if (actions.some((action) => action === null)) return null;
  const finalBoard = game.board;
  const initialBoard = initial.board;
  const side = (seat: number | null) => (seat === null ? null : seat === black ? "black" : "white");
  const sameBoard = (cells: readonly (number | null)[], saved: unknown[][]) =>
    saved.flat().every((cell, i) => cell === side(cells[i] ?? null));

  return () => {
    const ctx = { now: at, random: () => 0 };
    const rebuilt: ReversiEvent[] = [{ type: "started", at, black }];
    let state = reversi.apply(reversi.initialState(parsed, 2), rebuilt[0]!);
    if (initial.turn !== "black" || !sameBoard(state.board, initialBoard)) return null;
    for (const action of actions) {
      if (!action) return null;
      const seat = action.side === "black" ? black : 1 - black;
      let generated: readonly ReversiEvent[];
      if (action.type === "place") {
        const decision = reversi.decide(
          state,
          seat,
          { type: "place", x: action.x, y: action.y },
          ctx,
        );
        if (!decision.ok) return null;
        generated = decision.events;
      } else {
        generated = reversi.forfeit(state, seat, action.reason, ctx);
      }
      const passes = generated.flatMap((event) =>
        event.type === "passed" ? [side(event.seat)] : [],
      );
      if (
        generated.length !== 1 + action.passedColors.length ||
        passes.some((pass, i) => pass !== action.passedColors[i]) ||
        passes.length !== action.passedColors.length
      )
        return null;
      for (const event of generated) state = reversi.apply(state, event);
      rebuilt.push(...generated);
    }
    const result = reversi.outcome(state);
    if (
      !result ||
      !sameBoard(state.board, finalBoard) ||
      result.detail.reason !== reason ||
      result.detail.stones[black] !== stoneCounts.black ||
      result.detail.stones[1 - black] !== stoneCounts.white ||
      result.placements.some(
        ({ seat, rank }) => rank !== (winner === null || winner === side(seat) ? 1 : 2),
      )
    )
      return null;
    const kifu = {
      gameId: reversi.id,
      rulesVersion: reversi.rulesVersion,
      seatCount: 2,
      settings: parsed,
      events: rebuilt,
    };
    if (JSON.stringify(replay(reversi, kifu)) !== JSON.stringify(state)) return null;
    return { ...kifu, outcome: result };
  };
};
