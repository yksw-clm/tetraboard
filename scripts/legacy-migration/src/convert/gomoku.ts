import { replay } from "../../../../packages/game-core/src/index.ts";
import {
  gomoku,
  SIZE,
  type GomokuEvent,
  type Square,
} from "../../../../packages/gomoku/src/index.ts";
import { object, type Row } from "../jsonl.ts";
import { isForfeitReason, readBoard } from "./match-input.ts";
import type { ReadGame } from "./matches.ts";

const isColor = (value: unknown): value is "black" | "white" =>
  value === "black" || value === "white";
const coordinate = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 && value < SIZE;
const isSquare = (value: unknown): value is Square =>
  object(value) && coordinate(value.x) && coordinate(value.y);

export function readGomokuAction(event: Row, assigned: readonly unknown[]) {
  const seat = assigned.indexOf(event.color);
  if (seat < 0) return null;
  if (event.type === "place" && isSquare(event.position)) {
    const { x, y } = event.position;
    return { type: "place", seat, x, y } as const;
  }
  if (event.type === "eliminate" && isForfeitReason(event.reason))
    return { type: "eliminate", seat, reason: event.reason } as const;
  return null;
}

export function gomokuClock(settings: Row) {
  const { timeControl } = settings;
  return (
    object(timeControl) && {
      mainMs: timeControl.mainTimeMs,
      byoyomiMs: timeControl.byoyomiMs,
    }
  );
}

export function sameGomokuBoard(
  board: readonly (number | null)[],
  saved: unknown[],
  assigned: readonly string[],
) {
  return board.every((seat, i) => saved[i] === (seat === null ? null : assigned[seat]));
}

function lineKeys(lines: readonly (readonly Square[])[]) {
  return lines
    .map((line) =>
      line
        .map(({ x, y }) => y * SIZE + x)
        .toSorted()
        .join(","),
    )
    .toSorted();
}

export const readGomoku: ReadGame = (record, initial, events, players, at) => {
  const assigned = players.map(({ color }) => color);
  if (assigned.length !== 2 || !assigned.every(isColor) || new Set(assigned).size !== 2)
    return "seats";
  const black = assigned.indexOf("black");
  const { game, settings } = record;
  const parsed =
    object(settings) &&
    gomoku.parseSettings({
      forbiddenRules: settings.forbiddenRules,
      timeControl: gomokuClock(settings),
    });
  if (!parsed) return "settings";
  const initialBoard = readBoard(initial.board, SIZE, isColor);
  if (
    !initialBoard ||
    initial.status !== "playing" ||
    !isColor(initial.turn) ||
    initial.forbiddenRules !== parsed.forbiddenRules
  )
    return "initial";
  if (!object(game) || game.status !== "finished" || !object(game.result)) return "result";
  const finalBoard = readBoard(game.board, SIZE, isColor);
  const { reason, winner, stoneCounts, winningLines } = game.result;
  if (
    !finalBoard ||
    (reason !== "five" &&
      reason !== "board_full" &&
      reason !== "no_legal_moves" &&
      reason !== "last_player") ||
    (winner !== null && !isColor(winner)) ||
    !object(stoneCounts) ||
    ![stoneCounts.black, stoneCounts.white].every(
      (n) => typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= SIZE ** 2,
    ) ||
    !Array.isArray(winningLines) ||
    winningLines.length > 4 ||
    !winningLines.every(
      (line) =>
        Array.isArray(line) && line.length >= 5 && line.length <= SIZE && line.every(isSquare),
    )
  )
    return "result";
  const actions = events.map((event) => readGomokuAction(event, assigned));
  if (!actions.every((action) => action !== null)) return "event";

  return () => {
    const ctx = { now: at, random: () => 0 };
    const start = { type: "started", at, black } as const;
    const rebuilt: GomokuEvent[] = [start];
    let state = gomoku.apply(gomoku.initialState(parsed, 2), start);
    if (initial.turn !== "black" || !sameGomokuBoard(state.board, initialBoard, assigned))
      return "initial_board";
    for (const [i, action] of actions.entries()) {
      let generated: readonly GomokuEvent[];
      if (action.type === "place") {
        const decision = gomoku.decide(state, action.seat, action, ctx);
        if (!decision.ok) return "rejected";
        generated = decision.events;
      } else {
        generated = gomoku.forfeit(state, action.seat, action.reason, ctx);
      }
      if (generated.length === 0) return "rejected";
      // 黒に打てる点がない局では、最後の着手に続けて規則が blocked を返す。
      const blocked =
        action.type === "place" && i === actions.length - 1 && reason === "no_legal_moves";
      if (generated.length !== (blocked ? 2 : 1) || (blocked && generated[1]?.type !== "blocked"))
        return "auto_events";
      state = generated.reduce(gomoku.apply, state);
      rebuilt.push(...generated);
    }
    if (reason === "no_legal_moves" && rebuilt.at(-1)?.type !== "blocked") return "auto_events";
    const outcome = gomoku.outcome(state);
    if (!outcome) return "not_finished";
    if (!sameGomokuBoard(state.board, finalBoard, assigned)) return "final_board";
    if (
      outcome.detail.reason !== reason ||
      outcome.detail.stones[black] !== stoneCounts.black ||
      outcome.detail.stones[1 - black] !== stoneCounts.white ||
      outcome.placements.some(
        ({ seat, rank }) => rank !== (winner === null || winner === assigned[seat] ? 1 : 2),
      ) ||
      JSON.stringify(lineKeys(outcome.detail.lines)) !== JSON.stringify(lineKeys(winningLines))
    )
      return "result";
    const kifu = {
      gameId: gomoku.id,
      rulesVersion: gomoku.rulesVersion,
      seatCount: 2,
      settings: parsed,
      events: rebuilt,
    };
    if (JSON.stringify(replay(gomoku, kifu)) !== JSON.stringify(state)) return "replay";
    return { ...kifu, outcome, turnOrder: gomoku.turnOrder?.(state) ?? null, knockouts: null };
  };
};
