import {
  colors,
  fourGomoku,
  teamForColor,
  type Color,
  type FourGomokuEvent,
} from "../../../../packages/four-gomoku/src/index.ts";
import { replay } from "../../../../packages/game-core/src/index.ts";
import { SIZE } from "../../../../packages/gomoku/src/index.ts";
import { object } from "../jsonl.ts";
import { gomokuClock, readGomokuAction, sameGomokuBoard } from "./gomoku.ts";
import { isForfeitReason, readBoard } from "./match-input.ts";
import type { ReadGame } from "./matches.ts";

const isColor = (value: unknown): value is Color => colors.some((color) => color === value);
const teams = ["black-red", "white-blue"] as const;

function readResult(value: unknown, assigned: readonly Color[], mode: "singles" | "doubles") {
  if (!object(value) || value.mode !== mode) return null;
  const { reason } = value;
  if (mode === "singles") {
    const { standings } = value;
    if (
      (reason !== "ranked" && reason !== "last_player" && reason !== "board_full") ||
      !Array.isArray(standings) ||
      standings.length !== 4
    )
      return null;
    const entries = new Map<Color, { rank: number; reason: string }>();
    for (const entry of standings) {
      if (
        !object(entry) ||
        !isColor(entry.color) ||
        entries.has(entry.color) ||
        typeof entry.rank !== "number" ||
        !Number.isInteger(entry.rank) ||
        entry.rank < 1 ||
        entry.rank > 4 ||
        (entry.reason !== "five" &&
          entry.reason !== "last_player" &&
          entry.reason !== "board_full" &&
          !isForfeitReason(entry.reason))
      )
        return null;
      entries.set(entry.color, { rank: entry.rank, reason: entry.reason });
    }
    return {
      reason,
      ranks: assigned.map((color) => entries.get(color)!.rank),
      seatReasons: assigned.map((color) => entries.get(color)!.reason),
    };
  }
  const { winner } = value;
  if (
    (reason !== "five" && reason !== "team_eliminated" && reason !== "board_full") ||
    (winner !== null && winner !== teams[0] && winner !== teams[1])
  )
    return null;
  return {
    reason,
    ranks: assigned.map((color) =>
      winner === null || winner === teams[teamForColor[color]] ? 1 : 2,
    ),
    seatReasons: null,
  };
}

export const readFourGomoku: ReadGame = (record, initial, events, players, at) => {
  const assigned = players.map(({ color }) => color);
  if (assigned.length !== 4 || !assigned.every(isColor) || new Set(assigned).size !== 4)
    return "seats";
  const { game, settings, replay: savedReplay } = record;
  const parsed =
    object(settings) &&
    fourGomoku.parseSettings({
      mode: settings.mode,
      timeControl: gomokuClock(settings),
    });
  if (!parsed) return "settings";
  const initialBoard = readBoard(initial.board, SIZE, isColor);
  const omitted = object(savedReplay) ? savedReplay.omittedLastMoves : undefined;
  if (
    !initialBoard ||
    initial.status !== "playing" ||
    !isColor(initial.turn) ||
    initial.mode !== parsed.mode ||
    (omitted !== undefined &&
      (!Array.isArray(omitted) ||
        !omitted.every(
          (i) => typeof i === "number" && Number.isSafeInteger(i) && i >= 0 && i < events.length,
        )))
  )
    return "initial";
  if (!object(game) || game.status !== "finished" || game.mode !== parsed.mode) return "result";
  const finalBoard = readBoard(game.board, SIZE, isColor);
  const saved = readResult(game.result, assigned, parsed.mode);
  if (!finalBoard || !saved) return "result";
  const actions = events.map((event) => readGomokuAction(event, assigned));
  if (!actions.every((action) => action !== null)) return "event";

  return () => {
    const ctx = { now: at, random: () => 0 };
    const start = { type: "started", at, colors: assigned } as const;
    const rebuilt: FourGomokuEvent[] = [start];
    let state = fourGomoku.apply(fourGomoku.initialState(parsed, 4), start);
    if (initial.turn !== "black" || !sameGomokuBoard(state.board, initialBoard, assigned))
      return "initial_board";
    for (const action of actions) {
      let generated: readonly FourGomokuEvent[];
      if (action.type === "place") {
        const decision = fourGomoku.decide(state, action.seat, action, ctx);
        if (!decision.ok) return "rejected";
        generated = decision.events;
      } else {
        generated = fourGomoku.forfeit(state, action.seat, action.reason, ctx);
      }
      if (generated.length === 0) return "rejected";
      state = generated.reduce(fourGomoku.apply, state);
      rebuilt.push(...generated);
    }
    const outcome = fourGomoku.outcome(state);
    if (!outcome) return "not_finished";
    if (!sameGomokuBoard(state.board, finalBoard, assigned)) return "final_board";
    if (
      outcome.detail.reason !== saved.reason ||
      outcome.placements.some(({ seat, rank }) => rank !== saved.ranks[seat]) ||
      saved.seatReasons?.some((reason, seat) => reason !== outcome.detail.seatReasons[seat])
    )
      return "result";
    const kifu = {
      gameId: fourGomoku.id,
      rulesVersion: fourGomoku.rulesVersion,
      seatCount: 4,
      settings: parsed,
      events: rebuilt,
    };
    if (JSON.stringify(replay(fourGomoku, kifu)) !== JSON.stringify(state)) return "replay";
    return { ...kifu, outcome, turnOrder: fourGomoku.turnOrder?.(state) ?? null, knockouts: null };
  };
};
