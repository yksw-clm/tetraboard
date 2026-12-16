import type { DecideContext, Seat } from "@tetraboard/game-core";
import type {
  CreateRoomInput,
  PlayerId,
  RoomErrorCode,
  RoomRecord,
  RoomResult,
  RoomSnapshot,
} from "@tetraboard/realtime-api";
import { findGame, type AnyGame } from "../games.ts";

export interface RoomValues {
  readonly gameId: string;
  readonly rulesVersion: number;
  readonly settings: unknown;
  readonly seatCount: number;
  readonly hostId: PlayerId;
}

export interface LoadedRoom {
  readonly values: RoomValues;
  readonly game: AnyGame;
  readonly seats: readonly (PlayerId | null)[];
  readonly events: readonly unknown[];
  readonly state: unknown;
}

type Write =
  | { readonly kind: "create" }
  | { readonly kind: "join"; readonly seat: Seat; readonly playerId: PlayerId }
  | {
      readonly kind: "events";
      readonly previousCount: number;
      readonly events: readonly unknown[];
    };

export type RoomDecision = RoomResult<{
  readonly snapshot: RoomSnapshot;
  readonly change?: { readonly room: LoadedRoom; readonly write: Write };
}>;

function ok<T>(value: T): RoomResult<T> {
  return { ok: true, value };
}

function reject(code: RoomErrorCode): RoomResult<never> {
  return { ok: false, error: { code } };
}

function seatOf(room: LoadedRoom, playerId: PlayerId | null): Seat | null {
  if (playerId === null) return null;
  const seat = room.seats.indexOf(playerId);
  return seat === -1 ? null : seat;
}

function makeSnapshot(room: LoadedRoom, playerId: PlayerId | null): RoomSnapshot {
  const { values, state, seats, game, events } = room;
  const yourSeat = seatOf(room, playerId);
  const started = events.length > 0;
  const outcome = started ? game.outcome(state) : null;
  return {
    gameId: values.gameId,
    hostId: values.hostId,
    seatCount: values.seatCount,
    seats,
    status: !started ? "waiting" : outcome === null ? "playing" : "finished",
    yourSeat,
    pendingSeats: started && outcome === null ? game.pendingSeats(state) : [],
    game: started
      ? game.view(
          state,
          yourSeat === null ? { kind: "spectator" } : { kind: "seat", seat: yourSeat },
        )
      : null,
    outcome,
  };
}

function changed(room: LoadedRoom, playerId: PlayerId, write: Write): RoomDecision {
  return ok({ snapshot: makeSnapshot(room, playerId), change: { room, write } });
}

function withEvents(
  room: LoadedRoom,
  playerId: PlayerId,
  events: readonly unknown[],
  state: unknown,
): RoomDecision {
  if (events.length === 0) return ok({ snapshot: makeSnapshot(room, playerId) });
  return changed(
    {
      ...room,
      events: [...room.events, ...events],
      state: events.reduce((current, event) => room.game.apply(current, event), state),
    },
    playerId,
    { kind: "events", previousCount: room.events.length, events },
  );
}

export function createRoom(room: LoadedRoom | null, input: CreateRoomInput): RoomDecision {
  if (room !== null) return reject("room_exists");
  const game = findGame(input.gameId);
  if (game === null) return reject("unknown_game");
  const settings =
    input.settings === undefined ? game.defaultSettings : game.parseSettings(input.settings);
  if (settings === null) return reject("invalid_settings");
  const seatCount = input.seatCount === undefined ? game.seats.min : input.seatCount;
  if (!Number.isInteger(seatCount) || seatCount < game.seats.min || seatCount > game.seats.max) {
    return reject("invalid_seat_count");
  }
  return changed(
    {
      values: {
        gameId: game.id,
        rulesVersion: game.rulesVersion,
        settings,
        seatCount,
        hostId: input.hostId,
      },
      game,
      seats: Array.from({ length: seatCount }, () => null),
      events: [],
      state: null,
    },
    input.hostId,
    { kind: "create" },
  );
}

export function joinRoom(
  room: LoadedRoom | null,
  { playerId, seat }: { readonly playerId: PlayerId; readonly seat?: Seat },
): RoomDecision {
  if (room === null) return reject("room_not_found");
  if (room.events.length > 0) return reject("already_started");
  const seated = seatOf(room, playerId);
  if (seated !== null) {
    if (seat !== undefined && seat !== seated) return reject("already_seated");
    return ok({ snapshot: makeSnapshot(room, playerId) });
  }

  if (seat === undefined) {
    seat = room.seats.indexOf(null);
    if (seat === -1) return reject("room_full");
  } else {
    if (!Number.isInteger(seat) || seat < 0 || seat >= room.values.seatCount) {
      return reject("invalid_seat");
    }
    if (room.seats[seat] !== null) return reject("seat_taken");
  }
  const seats = room.seats.with(seat, playerId);
  return changed({ ...room, seats }, playerId, { kind: "join", seat, playerId });
}

export function startRoom(
  room: LoadedRoom | null,
  playerId: PlayerId,
  ctx: DecideContext,
): RoomDecision {
  if (room === null) return reject("room_not_found");
  if (playerId !== room.values.hostId) return reject("not_host");
  if (room.events.length > 0) return reject("already_started");
  if (room.seats.includes(null)) return reject("seats_not_filled");
  const state = room.game.initialState(room.values.settings, room.values.seatCount);
  return withEvents(room, playerId, room.game.setup(state, ctx), state);
}

function playingSeat(room: LoadedRoom, playerId: PlayerId): RoomResult<Seat> {
  if (room.events.length === 0) return reject("not_started");
  const seat = seatOf(room, playerId);
  if (seat === null) return reject("not_seated");
  if (room.game.outcome(room.state) !== null) return reject("game_finished");
  return ok(seat);
}

export function actInRoom(
  room: LoadedRoom | null,
  playerId: PlayerId,
  action: unknown,
  ctx: DecideContext,
): RoomDecision {
  if (room === null) return reject("room_not_found");
  const seat = playingSeat(room, playerId);
  if (!seat.ok) return seat;
  const { game, state } = room;
  const parsed = game.parseAction(action);
  if (parsed === null) return reject("invalid_action");
  if (!game.pendingSeats(state).includes(seat.value)) return reject("not_your_turn");

  const decision = game.decide(state, seat.value, parsed, ctx);
  if (!decision.ok) return { ok: false, error: { code: "rejected", reason: decision.reason } };
  return withEvents(room, playerId, decision.events, state);
}

export function resignFromRoom(
  room: LoadedRoom | null,
  playerId: PlayerId,
  ctx: DecideContext,
): RoomDecision {
  if (room === null) return reject("room_not_found");
  const seat = playingSeat(room, playerId);
  if (!seat.ok) return seat;
  const events = room.game.forfeit(room.state, seat.value, "resigned", ctx);
  if (events.length === 0) return reject("cannot_resign");
  return withEvents(room, playerId, events, room.state);
}

export function readSnapshot(
  room: LoadedRoom | null,
  playerId: PlayerId | null,
): RoomResult<RoomSnapshot> {
  return room === null ? reject("room_not_found") : ok(makeSnapshot(room, playerId));
}

export function readRecord(room: LoadedRoom | null): RoomResult<RoomRecord> {
  if (room === null) return reject("room_not_found");
  if (room.events.length === 0) return reject("not_started");
  const { gameId, rulesVersion, settings, seatCount } = room.values;
  const players = room.seats.map((playerId) => {
    if (playerId === null) throw new Error("始まった対局に空き席がある");
    return playerId;
  });
  return ok({ gameId, rulesVersion, settings, seatCount, events: room.events, players });
}
