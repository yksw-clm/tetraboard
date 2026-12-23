import { isDeepStrictEqual } from "node:util";
import {
  replay,
  type GameDefinition,
  type GameTypes,
  type ForfeitReason,
} from "../../../../packages/game-core/src/index.ts";
import { object, type Row } from "../jsonl.ts";
import { isForfeitReason, readBoard, type Participant } from "./match-input.ts";
import type { MismatchDetail, ShapeDetail } from "./matches.ts";

export function shogiSeats<Side extends string>(sides: readonly Side[], players: Participant[]) {
  const assigned = players.map(({ side }) => sides.find((value) => value === side));
  return assigned.length === sides.length &&
    sides.every((side) => assigned.includes(side)) &&
    assigned.every((side) => side !== undefined)
    ? assigned
    : null;
}

type ShogiPosition = { board: unknown; hands: unknown; moveNumber: number };
export function readShogiPosition<Side extends string>(
  game: unknown,
  sides: readonly Side[],
  kinds: readonly string[],
): (Row & ShogiPosition & { result: Row }) | null {
  if (
    !object(game) ||
    game.status !== "finished" ||
    game.turn !== null ||
    !object(game.result) ||
    !object(game.hands) ||
    typeof game.moveNumber !== "number" ||
    !Number.isSafeInteger(game.moveNumber) ||
    game.moveNumber < 0
  )
    return null;
  const hands = game.hands;
  if (
    !sides.every((side) => {
      const hand = hands[side];
      return (
        object(hand) &&
        kinds.every((kind) => {
          const count = hand[kind];
          return typeof count === "number" && Number.isSafeInteger(count) && count >= 0;
        })
      );
    })
  )
    return null;
  const board = readBoard(
    game.board,
    9,
    (cell) =>
      object(cell) &&
      typeof cell.id === "number" &&
      Number.isSafeInteger(cell.id) &&
      cell.id >= 0 &&
      sides.some((side) => side === cell.side) &&
      (cell.kind === "king" || kinds.some((kind) => kind === cell.kind)) &&
      typeof cell.promoted === "boolean",
  );
  return board
    ? { ...game, board: game.board, hands, moveNumber: game.moveNumber, result: game.result }
    : null;
}

export function rebuildShogi<T extends GameTypes & { state: ShogiPosition }, Side extends string>(
  definition: GameDefinition<T>,
  settings: T["settings"],
  assigned: Side[],
  players: Participant[],
  initial: Row,
  saved: ShogiPosition,
  input: Row[],
  start: T["event"],
  at: number,
  compareResult: (state: T["state"]) => false | true | "mutual_perpetual_check",
  allowDeclaration = false,
  end?: T["event"],
) {
  const ids = initial.players;
  if (!object(ids) || !assigned.every((side, seat) => ids[side] === players[seat]!.id))
    return "initial" satisfies ShapeDetail;
  const actions: (
    | { seat: number; action: T["action"]; reason?: never }
    | { seat: number; reason: ForfeitReason }
  )[] = [];
  for (const event of input) {
    const { type, side, action, reason, proposed } = event;
    const seat = assigned.findIndex((value) => value === side);
    if (seat < 0) return "event" satisfies ShapeDetail;
    if (type === "eliminate" && isForfeitReason(reason)) {
      actions.push({ seat, reason });
      continue;
    }
    let parsed: T["action"] | null = null;
    if (type === "action" && object(action)) {
      const { from, to, promote, pieceKind } = action;
      if (action.type === "movePiece")
        parsed = definition.parseAction({ type: "move", from, to, promote });
      if (action.type === "dropPiece")
        parsed = definition.parseAction({ type: "drop", piece: pieceKind, to });
    } else if (type === "drawProposal") {
      parsed = definition.parseAction({ type: "draw", proposed });
    } else if (type === "declaration" && allowDeclaration) {
      parsed = definition.parseAction({ type: "declare" });
    }
    if (parsed === null) return "event" satisfies ShapeDetail;
    actions.push({ seat, action: parsed });
  }
  return () => {
    const seatCount = assigned.length;
    const ctx = { now: at, random: () => 0 };
    const events = [start];
    let state = definition.apply(definition.initialState(settings, seatCount), start);
    for (const entry of actions) {
      if ("action" in entry) {
        const decision = definition.decide(state, entry.seat, entry.action, ctx);
        if (!decision.ok) return "rejected" satisfies MismatchDetail;
        events.push(...decision.events);
        state = decision.events.reduce(definition.apply, state);
      } else {
        const generated = definition.forfeit(state, entry.seat, entry.reason, ctx);
        if (!generated.length) return "rejected" satisfies MismatchDetail;
        events.push(...generated);
        state = generated.reduce(definition.apply, state);
      }
    }
    if (end !== undefined) {
      if (definition.outcome(state)) return "result" satisfies MismatchDetail;
      events.push(end);
      state = definition.apply(state, end);
    }
    const outcome = definition.outcome(state);
    if (!outcome) return "not_finished" satisfies MismatchDetail;
    const { board, hands, moveNumber } = state;
    if (
      !isDeepStrictEqual(
        { board, hands, moveNumber },
        {
          board: saved.board,
          hands: saved.hands,
          moveNumber: saved.moveNumber,
        },
      )
    )
      return "final_board" satisfies MismatchDetail;
    const compared = compareResult(state);
    if (!compared) return "result" satisfies MismatchDetail;
    const kifu = {
      gameId: definition.id,
      rulesVersion: definition.rulesVersion,
      seatCount,
      settings,
      events,
    };
    try {
      if (!isDeepStrictEqual(replay(definition, kifu), state))
        return "replay" satisfies MismatchDetail;
    } catch {
      return "replay" satisfies MismatchDetail;
    }
    return {
      ...kifu,
      outcome,
      turnOrder: definition.turnOrder?.(state) ?? null,
      knockouts: definition.knockouts?.(state, events) ?? null,
      tactics: definition.tactics?.({ settings, events }) ?? null,
      exception:
        end !== undefined ? ("no_humans" as const) : compared === true ? undefined : compared,
    };
  };
}
