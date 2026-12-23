import type { DecideContext, GameDefinition, GameTypes, Seat } from "@tetraboard/game-core";
import {
  gameVersion,
  type RoomResult,
  type RoomSnapshot,
  type SeatOccupant,
} from "@tetraboard/realtime-api";
import { lobbySettings, type LobbyGame } from "#lib/lobby/catalog.ts";
import { practiceTimeControl, type PracticeOptions } from "./options";

export type PracticeGame = GameDefinition<GameTypes>;

export const practiceName = "CPU と練習";
export function practiceSettings(game: LobbyGame, options: PracticeOptions) {
  return lobbySettings(game, options.mode, practiceTimeControl, true);
}

export type PracticeRecord = {
  gameId: string;
  rulesVersion: number;
  settings: unknown;
  seatCount: number;
  seats: readonly SeatOccupant[];
  yourSeat: Seat;
  options: PracticeOptions;
  events: readonly unknown[];
};

export type PracticeMatch = PracticeRecord & { game: PracticeGame; state: unknown };

const human: SeatOccupant = { kind: "human", playerId: "practice-player" };

export function practiceSeats(seatCount: number, yourSeat: Seat, level: unknown): SeatOccupant[] {
  return Array.from({ length: seatCount }, (_, seat) =>
    seat === yourSeat ? human : { kind: "cpu", level },
  );
}

export function startMatch(
  game: PracticeGame,
  lobby: LobbyGame,
  options: PracticeOptions,
  ctx: DecideContext,
): PracticeMatch {
  const settings = game.parseSettings(practiceSettings(lobby, options));
  if (settings === null) throw new Error("練習の設定が規則に合いません。");
  const seatCount = lobby.seats;
  const initial = game.initialState(settings, seatCount);
  const events = game.setup(initial, ctx);
  const state = events.reduce(game.apply, initial);
  const first = game.pendingSeats(state)[0];
  const yourSeat =
    seatCount === 2 && options.side !== "random" && first !== undefined
      ? options.side === "first"
        ? first
        : 1 - first
      : Math.floor(ctx.random() * seatCount);
  return {
    game,
    state,
    gameId: game.id,
    rulesVersion: game.rulesVersion,
    settings,
    seatCount,
    seats: practiceSeats(seatCount, yourSeat, options.level),
    yourSeat,
    options,
    events,
  };
}

function withEvents(match: PracticeMatch, events: readonly unknown[]): PracticeMatch {
  return events.length === 0
    ? match
    : {
        ...match,
        events: [...match.events, ...events],
        state: events.reduce(match.game.apply, match.state),
      };
}

export function seatView(match: PracticeMatch, seat: Seat) {
  return match.game.view(match.state, { kind: "seat", seat });
}

export function snapshotOf(match: PracticeMatch): RoomSnapshot {
  const { game, gameId, state, seats, yourSeat, settings, seatCount } = match;
  const outcome = game.outcome(state);
  const view = seatView(match, yourSeat);
  return {
    name: practiceName,
    gameId,
    settings,
    seats,
    yourSeat,
    seatCount,
    hostId: "practice-host",
    rated: null,
    tournament: null,
    status: outcome === null ? "playing" : "finished",
    leftSeats: [],
    readySeats: [],
    startsAt: null,
    lastMatch: null,
    disconnectedSeats: [],
    pendingSeats: outcome === null ? game.pendingSeats(state) : [],
    game: view,
    version: gameVersion(view),
    outcome,
  };
}

export function actAtSeat(
  match: PracticeMatch,
  seat: Seat,
  action: unknown,
  version: string,
  ctx: DecideContext,
): RoomResult<PracticeMatch> {
  const { game, state } = match;
  if (game.outcome(state) !== null) return { ok: false, error: { code: "game_finished" } };
  const parsed = game.parseAction(action);
  if (parsed === null) return { ok: false, error: { code: "invalid_action" } };
  if (version !== gameVersion(seatView(match, seat)))
    return { ok: false, error: { code: "stale" } };
  const decision = game.decide(state, seat, parsed, ctx);
  return decision.ok
    ? { ok: true, value: withEvents(match, decision.events) }
    : { ok: false, error: { code: "rejected", reason: decision.reason } };
}

export function resignMatch(match: PracticeMatch, ctx: DecideContext): RoomResult<PracticeMatch> {
  const { game, state, yourSeat } = match;
  if (game.outcome(state) !== null) return { ok: false, error: { code: "game_finished" } };
  const events = game.forfeit(state, yourSeat, "resigned", ctx);
  return events.length
    ? { ok: true, value: withEvents(match, events) }
    : { ok: false, error: { code: "cannot_resign" } };
}

export function nextDeadline(match: PracticeMatch) {
  return match.game.outcome(match.state) === null ? match.game.nextDeadline(match.state) : null;
}

export function passDeadline(match: PracticeMatch, ctx: DecideContext): PracticeMatch {
  const deadline = nextDeadline(match);
  return deadline !== null && deadline <= ctx.now
    ? withEvents(match, match.game.onDeadline(match.state, ctx))
    : match;
}

export function playCpuAction(
  match: PracticeMatch,
  seat: Seat,
  action: unknown,
  version: string,
  ctx: DecideContext,
) {
  const afterDeadline = passDeadline(match, ctx);
  if (afterDeadline !== match) return { ok: true, value: afterDeadline } as const;
  if (
    !match.game.pendingSeats(match.state).includes(seat) ||
    version !== gameVersion(seatView(match, seat))
  ) {
    return { ok: false, error: { code: "stale" } } as const;
  }
  return actAtSeat(match, seat, action, version, ctx);
}
