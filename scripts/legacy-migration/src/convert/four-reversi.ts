import { replay } from "../../../../packages/game-core/src/index.ts";
import {
  colors,
  fourReversi,
  teamForColor,
  type Color,
  type FourReversiEvent,
} from "../../../../packages/four-reversi/src/index.ts";
import { object, type Row } from "../jsonl.ts";
import { readBoard, readReversiEvent } from "./match-input.ts";
import type { ReadGame } from "./matches.ts";

const isColor = (value: unknown): value is Color => colors.some((color) => color === value);
const teams = ["black-red", "white-blue"] as const;
const stoneCount = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 64;

export function ratedFourReversi({ fourReversiRating, settings, game }: Row): boolean {
  if (
    fourReversiRating == null ||
    !object(settings) ||
    settings.mode !== "singles" ||
    !object(game) ||
    !object(game.result) ||
    game.result.mode !== "singles"
  )
    return false;
  // 旧版の eligibleSkillMatch が使うレート戦の持ち時間。
  const clock = settings.timeControl;
  return (
    object(clock) &&
    ((clock.mainTimeMs === 0 && clock.byoyomiMs === 30_000) ||
      (clock.mainTimeMs === 180_000 && clock.byoyomiMs === 0))
  );
}

function readResult(value: unknown, assigned: readonly Color[], mode: "singles" | "doubles") {
  if (!object(value) || value.mode !== mode) return null;
  const { reason } = value;
  if (mode === "singles") {
    const { standings } = value;
    if (
      (reason !== "board_full" && reason !== "all_passed" && reason !== "last_player") ||
      !Array.isArray(standings) ||
      standings.length !== 4
    )
      return null;
    const ranks = new Map<Color, number>();
    const stones = new Map<Color, number | null>();
    for (const entry of standings) {
      if (
        !object(entry) ||
        !isColor(entry.color) ||
        ranks.has(entry.color) ||
        typeof entry.rank !== "number" ||
        !Number.isInteger(entry.rank) ||
        entry.rank < 1 ||
        entry.rank > 4 ||
        (entry.stoneCount !== undefined && !stoneCount(entry.stoneCount))
      )
        return null;
      ranks.set(entry.color, entry.rank);
      stones.set(entry.color, entry.stoneCount ?? null);
    }
    return {
      reason,
      ranks: assigned.map((color) => ranks.get(color)),
      stones: assigned.map((color) => stones.get(color)),
      totals: null,
    };
  }
  const { winner, stoneCounts, teamTotals } = value;
  if (
    (reason !== "board_full" && reason !== "all_passed" && reason !== "team_eliminated") ||
    (winner !== null && winner !== "black-red" && winner !== "white-blue") ||
    !Array.isArray(stoneCounts) ||
    (reason === "team_eliminated"
      ? teamTotals !== null
      : !object(teamTotals) || !teams.every((team) => stoneCount(teamTotals[team])))
  )
    return null;
  const stones = new Map<Color, number>();
  for (const entry of stoneCounts) {
    if (
      !object(entry) ||
      !isColor(entry.color) ||
      stones.has(entry.color) ||
      !stoneCount(entry.count)
    )
      return null;
    stones.set(entry.color, entry.count);
  }
  return {
    reason,
    ranks: assigned.map((color) =>
      winner === null || winner === teams[teamForColor[color]] ? 1 : 2,
    ),
    stones: assigned.map((color) => stones.get(color) ?? null),
    totals: object(teamTotals) ? teams.map((team) => teamTotals[team]) : null,
  };
}

export const readFourReversi: ReadGame = (record, initial, events, players, at) => {
  const assigned = players.map(({ color }) => color);
  if (assigned.length !== 4 || !assigned.every(isColor) || new Set(assigned).size !== 4)
    return "seats";
  const { game, settings } = record;
  const clock = object(settings) ? settings.timeControl : undefined;
  const parsed = fourReversi.parseSettings({
    mode: object(settings) && settings.mode,
    timeControl: object(clock) && { mainMs: clock.mainTimeMs, byoyomiMs: clock.byoyomiMs },
  });
  if (!parsed) return "settings";
  if (record.fourReversiRating != null && !ratedFourReversi(record)) return "rated_settings";
  const initialBoard = readBoard(initial.board, 8, isColor);
  if (
    !initialBoard ||
    initial.status !== "playing" ||
    !isColor(initial.turn) ||
    initial.mode !== parsed.mode
  )
    return "initial";
  if (!object(game) || game.status !== "finished" || game.mode !== parsed.mode) return "result";
  const finalBoard = readBoard(game.board, 8, isColor);
  const saved = readResult(game.result, assigned, parsed.mode);
  if (!finalBoard || !saved) return "result";
  const actions = events.map((event) => readReversiEvent(event, isColor, 8, 4));
  if (!actions.every((action) => action !== null)) return "event";
  const sameBoard = (board: readonly (number | null)[], old: unknown[]) =>
    old.every((cell, i) => cell === (board[i] === null ? null : assigned[board[i]!]));

  return () => {
    const ctx = { now: at, random: () => 0 };
    const start = { type: "started", at, colors: assigned } as const;
    const rebuilt: FourReversiEvent[] = [start];
    let state = fourReversi.apply(fourReversi.initialState(parsed, 4), start);
    if (initial.turn !== "black" || !sameBoard(state.board, initialBoard)) return "initial_board";
    for (const action of actions) {
      const seat = assigned.indexOf(action.side);
      let generated: readonly FourReversiEvent[];
      if (action.type === "place") {
        const decision = fourReversi.decide(
          state,
          seat,
          { type: "place", x: action.x, y: action.y },
          ctx,
        );
        if (!decision.ok) return "rejected";
        generated = decision.events;
      } else {
        generated = fourReversi.forfeit(state, seat, action.reason, ctx);
      }
      if (generated.length === 0) return "rejected";
      const passes = generated.flatMap((event) =>
        event.type === "passed" ? [assigned[event.seat]] : [],
      );
      if (
        passes.length !== action.passedColors.length ||
        passes.some((color, i) => color !== action.passedColors[i])
      )
        return action.type === "eliminate" ? "auto_events_after_forfeit" : "auto_events";
      state = generated.reduce(fourReversi.apply, state);
      rebuilt.push(...generated);
    }
    const outcome = fourReversi.outcome(state);
    if (!outcome) return "not_finished";
    if (!sameBoard(state.board, finalBoard)) return "final_board";
    const { detail, placements } = outcome;
    if (
      detail.reason !== saved.reason ||
      // 旧版が石の数を持たない席（stoneCount がない）は照合しない。
      detail.stones.some(
        (count, seat) => saved.stones[seat] != null && count !== saved.stones[seat],
      ) ||
      placements.some(({ seat, rank }) => rank !== saved.ranks[seat]) ||
      saved.totals?.some(
        (total, team) =>
          total !==
          placements.reduce(
            (sum, placement) =>
              sum + (placement.team === team ? (detail.stones[placement.seat] ?? 0) : 0),
            0,
          ),
      )
    )
      return "result";
    const kifu = {
      gameId: fourReversi.id,
      rulesVersion: fourReversi.rulesVersion,
      seatCount: 4,
      settings: parsed,
      events: rebuilt,
    };
    if (JSON.stringify(replay(fourReversi, kifu)) !== JSON.stringify(state)) return "replay";
    return { ...kifu, outcome, turnOrder: fourReversi.turnOrder?.(state) ?? null, knockouts: null };
  };
};
