import type { RatedRecord } from "@tetraboard/realtime-api";
import type { RatingChange, RatingExclusion } from "@tetraboard/rating-store";
import { parseTimeControl, ratedCpuTier } from "@tetraboard/game-core";
import { publicEloRating, publicSkillRating, skillPolicy } from "@tetraboard/rating/public";
import type { DecideContext, Seat } from "@tetraboard/game-core";
import { gameVersion, parseRoomName, PLAYING_DISCONNECT_MS } from "@tetraboard/realtime-api";
import type {
  CreateRatedRoomInput,
  CreateTournamentRoomInput,
  TournamentAbortReason,
  CreateRoomInput,
  RoomEntryStatus,
  PlayerId,
  RoomErrorCode,
  RoomRecord,
  RoomResult,
  RoomSnapshot,
  LastMatch,
  SeatOccupant,
} from "@tetraboard/realtime-api";
import { findGame, type AnyGame } from "../games.ts";
import type { TournamentPoint } from "../tournament/points.ts";
import { tournamentGames } from "../tournament/games.ts";

export interface RoomValues {
  readonly name: string;
  readonly roomId: string | null;
  readonly gameId: string;
  readonly rulesVersion: number;
  readonly settings: unknown;
  readonly seatCount: number;
  readonly hostId: PlayerId | null;
  /** ホストが退室し、まだ移す先がいない。作っただけで座っていないホストとは区別する。 */
  readonly hostLeft: boolean;
  readonly cpuMoveDelayMs: number;
}

/** 全員がそろってから対局を始めるまでの秒読みの長さ（ADR 0085 の決定 2）。 */
export const COUNTDOWN_MS = 3000;
export const FIXED_COUNTDOWN_MS = 5000;
const FIXED_DEADLINE_MS = 30_000;
const OUTSIDE_PLAY_DISCONNECT_MS = 180_000;

export type RatedSeat = {
  readonly accountId: PlayerId | null;
  readonly rating: number;
  readonly sigma: number | null;
  readonly games: number | null;
  readonly record?: RatedRecord;
};

export interface FixedRoom {
  readonly deadlineAt: number;
  readonly startedAt: number | null;
  readonly abortedAt: number | null;
  readonly abortReason: "deadline" | TournamentAbortReason | null;
  readonly returnees: readonly PlayerId[];
  readonly releaseRetryAt: number | null;
  readonly releaseAttempts: number;
  readonly releasedAt: number | null;
}

export interface RatedRoom {
  readonly seats: readonly RatedSeat[];
  readonly exclusion: RatingExclusion | null;
  readonly result: readonly (RatingChange | null)[] | null;
}

export interface TournamentRoom {
  readonly tournamentId: string;
  readonly points: readonly TournamentPoint[] | null;
  readonly endsAt: number;
  readonly cpuLevel: unknown;
  readonly replaced: readonly PlayerId[];
  /** CPU への交代後も作成の呼び直しを照合できるように残す。 */
  readonly originalSeats: readonly SeatOccupant[];
}

export type SavedMatch = Omit<LastMatch, "yourSeat"> & { readonly matchId: string };

export interface LoadedRoom {
  readonly matchId: string | null;
  readonly savedMatch: SavedMatch | null;
  readonly fixed: FixedRoom | null;
  readonly fixedSaved: boolean;
  readonly tournament: TournamentRoom | null;
  readonly rated: RatedRoom | null;
  readonly values: RoomValues;
  readonly game: AnyGame;
  readonly seats: readonly (SeatOccupant | null)[];
  readonly seatJoinedAt: readonly (number | null)[];
  readonly leftSeats: ReadonlySet<Seat>;
  readonly disconnectedAt: readonly (number | null)[];
  readonly readySeats: ReadonlySet<Seat>;
  readonly startsAt: number | null;
  readonly droppedSeats: ReadonlySet<Seat>;
  readonly matchPlayers: readonly SeatOccupant[];
  readonly events: readonly unknown[];
  readonly state: unknown;
}

type Write =
  | { readonly kind: "rename" }
  | { readonly kind: "replaceTournamentSeats" }
  | { readonly kind: "settings"; readonly settingsJson: string }
  | { readonly kind: "ready"; readonly seat: Seat; readonly ready: boolean }
  | { readonly kind: "removePlayer"; readonly seat: Seat }
  | { readonly kind: "create"; readonly settingsJson: string }
  | { readonly kind: "seat"; readonly seat: Seat; readonly occupant: SeatOccupant | null }
  | {
      readonly kind: "leave";
      readonly seat: Seat;
      readonly removeSeat: boolean;
      readonly previousCount: number;
      readonly eventsJson: readonly string[];
    }
  | ((
      | { readonly kind: "events" }
      | { readonly kind: "start"; readonly matchId: string }
      | { readonly kind: "drop"; readonly seat: Seat }
    ) & {
      readonly previousCount: number;
      readonly eventsJson: readonly string[];
    });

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

/**
 * 退室していない人間の席。退室した人は観戦者と同じに扱うため、席が残っていても null を返す。
 */
export function activeSeatOf(room: LoadedRoom, playerId: PlayerId | null): Seat | null {
  if (playerId === null) return null;
  const seat = room.seats.findIndex(
    (occupant, index) =>
      occupant?.kind === "human" && occupant.playerId === playerId && !room.leftSeats.has(index),
  );
  return seat === -1 ? null : seat;
}

const seatOf = activeSeatOf;

/**
 * ホストが退室していれば、退室していない席の人間のうち最も早く席に着いた人
 * （同じ時刻なら席の番号が小さい人）へ移す。候補がいなければ退室の印を残し、
 * 次に人間が座ったときに移す。退室と着席の両方から呼び、ホストのいないルームを作らない。
 * 作っただけでまだ座っていないホストは、退室していないので動かさない。
 */
export function settleHost(room: LoadedRoom): LoadedRoom {
  if (!room.values.hostLeft) return room;
  let hostId: PlayerId | null = null;
  let earliest = Infinity;
  for (const [seat, occupant] of room.seats.entries()) {
    const joinedAt = room.seatJoinedAt[seat];
    if (
      occupant?.kind === "human" &&
      !room.leftSeats.has(seat) &&
      joinedAt != null &&
      joinedAt < earliest
    ) {
      earliest = joinedAt;
      hostId = occupant.playerId;
    }
  }
  return hostId === null ? room : { ...room, values: { ...room.values, hostId, hostLeft: false } };
}

export function isStarted(room: LoadedRoom): boolean {
  return room.matchPlayers.length > 0;
}

export function canStart(room: LoadedRoom): boolean {
  if (room.fixed !== null) {
    return (
      !isStarted(room) &&
      room.fixed.abortedAt === null &&
      room.seats.some((occupant) => occupant?.kind === "human") &&
      room.seats.every(
        (occupant, seat) =>
          occupant?.kind === "cpu" ||
          (occupant?.kind === "human" &&
            !room.leftSeats.has(seat) &&
            room.disconnectedAt[seat] === null),
      )
    );
  }
  return (
    !isStarted(room) &&
    room.seats.some((occupant) => occupant?.kind === "human") &&
    room.seats.every(
      (occupant, seat) =>
        occupant?.kind === "cpu" || (occupant?.kind === "human" && room.readySeats.has(seat)),
    )
  );
}

export function updateCountdown(room: LoadedRoom, now: number): LoadedRoom {
  const countdown = room.fixed === null ? COUNTDOWN_MS : FIXED_COUNTDOWN_MS;
  const startsAt = canStart(room) ? (room.startsAt ?? now + countdown) : null;
  return startsAt === room.startsAt ? room : { ...room, startsAt };
}

export function disconnectedSeats(room: LoadedRoom): readonly Seat[] {
  return room.disconnectedAt.flatMap((at, seat) => (at === null ? [] : [seat]));
}

function makeSnapshot(room: LoadedRoom, playerId: PlayerId | null): RoomSnapshot {
  const { values, state, seats, game, fixed, rated, tournament } = room;
  const publicRating = game.rating === "elo" ? publicEloRating : publicSkillRating;
  const yourSeat = seatOf(room, playerId);
  const started = isStarted(room);
  const outcome = started ? game.outcome(state) : null;
  const saved = room.savedMatch;
  const last =
    outcome !== null
      ? {
          outcome,
          players: room.matchPlayers,
          publicId: saved?.matchId === room.matchId ? saved.publicId : null,
        }
      : !started && room.startsAt === null
        ? saved
        : null;
  const lastSeat =
    last?.players.findIndex((player) => player.kind === "human" && player.playerId === playerId) ??
    -1;
  const view = started
    ? game.view(state, yourSeat === null ? { kind: "spectator" } : { kind: "seat", seat: yourSeat })
    : null;
  const fixedInfo =
    fixed === null
      ? null
      : {
          startDeadline: started || fixed.abortedAt !== null ? null : fixed.deadlineAt,
          aborted: fixed.abortedAt !== null,
          saved: room.fixedSaved,
        };
  return {
    lastMatch:
      last === null
        ? null
        : {
            publicId: last.publicId,
            outcome: last.outcome,
            players: last.players,
            yourSeat: lastSeat === -1 ? null : lastSeat,
          },
    name: values.name,
    gameId: values.gameId,
    settings: values.settings,
    hostId: values.hostId,
    tournament:
      tournament === null || fixedInfo === null
        ? null
        : {
            ...fixedInfo,
            tournamentId: tournament.tournamentId,
            endsAt: tournament.endsAt,
            youReplaced: playerId !== null && tournament.replaced.includes(playerId),
          },
    rated:
      rated === null || fixedInfo === null
        ? null
        : {
            ...fixedInfo,
            seats: rated.seats.map(({ rating, games, record }) => ({
              rating: publicRating(rating),
              games,
              ...(record ? { record } : {}),
            })),
            result:
              outcome === null
                ? null
                : rated.exclusion !== null
                  ? { excluded: true }
                  : rated.result === null
                    ? null
                    : {
                        excluded: false,
                        changes: rated.result.map((change) =>
                          change === null
                            ? null
                            : {
                                rating: publicRating(change.rating),
                                games: change.games,
                              },
                        ),
                      },
          },
    seatCount: values.seatCount,
    seats,
    status: !started ? "waiting" : outcome === null ? "playing" : "finished",
    readySeats:
      started || room.fixed !== null
        ? []
        : seats.flatMap((occupant, seat) =>
            occupant?.kind === "cpu" || room.readySeats.has(seat) ? [seat] : [],
          ),
    startsAt: room.startsAt,
    leftSeats: [...room.leftSeats].toSorted((left, right) => left - right),
    disconnectedSeats: disconnectedSeats(room),
    yourSeat,
    pendingSeats: started && outcome === null ? game.pendingSeats(state) : [],
    game: view,
    version: gameVersion(view),
    outcome,
  };
}

function changed(room: LoadedRoom, playerId: PlayerId | null, write: Write): RoomDecision {
  return ok({ snapshot: makeSnapshot(room, playerId), change: { room, write } });
}

function encodeJson(value: unknown): string {
  const json = JSON.stringify(value);
  if (json === undefined) throw new Error("ゲームの値を JSON に変換できない");
  return json;
}

function applyEvents(room: LoadedRoom, eventsJson: readonly string[], state: unknown): LoadedRoom {
  const decoded = eventsJson.map((json): unknown => JSON.parse(json));
  return {
    ...room,
    events: [...room.events, ...decoded],
    state: decoded.reduce((current, event) => room.game.apply(current, event), state),
  };
}

function withEvents(
  room: LoadedRoom,
  playerId: PlayerId | null,
  events: readonly unknown[],
  state: unknown,
  matchId?: string,
): RoomDecision {
  if (matchId === undefined && events.length === 0)
    return ok({ snapshot: makeSnapshot(room, playerId) });
  const eventsJson = events.map(encodeJson);
  return changed(applyEvents(room, eventsJson, state), playerId, {
    ...(matchId === undefined ? { kind: "events" } : { kind: "start", matchId }),
    previousCount: room.events.length,
    eventsJson,
  });
}

export function roomDeadline(room: LoadedRoom | null): number | null {
  if (room === null || !isStarted(room) || room.game.outcome(room.state) !== null) {
    return null;
  }
  return room.game.nextDeadline(room.state);
}

export function passDeadline(room: LoadedRoom, ctx: DecideContext): RoomDecision {
  const deadline = roomDeadline(room);
  if (deadline === null || ctx.now < deadline) return ok({ snapshot: makeSnapshot(room, null) });
  return withEvents(room, null, room.game.onDeadline(room.state, ctx), room.state);
}

function disconnectExpirations(room: LoadedRoom) {
  if (room.fixed !== null && !isStarted(room)) return { playing: false, seats: [] };
  const playing = isStarted(room) && room.game.outcome(room.state) === null;
  const delay = playing ? PLAYING_DISCONNECT_MS : OUTSIDE_PLAY_DISCONNECT_MS;
  const seats = room.seats.flatMap((occupant, seat) => {
    const at = room.disconnectedAt[seat];
    return occupant?.kind === "human" &&
      !room.leftSeats.has(seat) &&
      at != null &&
      !(playing && room.droppedSeats.has(seat))
      ? [{ seat, playerId: occupant.playerId, deadline: at + delay }]
      : [];
  });
  return { playing, seats };
}

export function disconnectDeadline(room: LoadedRoom): number | null {
  const { seats } = disconnectExpirations(room);
  return seats.length === 0 ? null : Math.min(...seats.map(({ deadline }) => deadline));
}

/** 期限の来た席を、席の番号順に 1 つずつ処理する。 */
export function passDisconnect(room: LoadedRoom, ctx: DecideContext): RoomDecision | null {
  const { playing, seats } = disconnectExpirations(room);
  const due = seats.find(({ deadline }) => deadline <= ctx.now);
  if (due === undefined) return null;
  if (!playing) return leaveRoom(room, due.playerId, ctx);

  const { game, state } = room;
  const eventsJson = game.forfeit(state, due.seat, "disconnected", ctx).map(encodeJson);
  return changed(
    {
      ...applyEvents(room, eventsJson, state),
      droppedSeats: new Set([...room.droppedSeats, due.seat]),
    },
    due.playerId,
    { kind: "drop", seat: due.seat, previousCount: room.events.length, eventsJson },
  );
}

export function renameRoom(room: LoadedRoom | null, name: string): RoomDecision {
  if (!room) return reject("room_not_found");
  const parsed = parseRoomName(name);
  if (parsed === null) return reject("invalid_room_name");
  if (parsed === room.values.name) return ok({ snapshot: makeSnapshot(room, null) });
  return changed({ ...room, values: { ...room.values, name: parsed } }, null, { kind: "rename" });
}

export function createRoom(room: LoadedRoom | null, input: CreateRoomInput): RoomDecision {
  if (room !== null) return reject("room_exists");
  const name = parseRoomName(input.name);
  if (name === null) return reject("invalid_room_name");
  const game = findGame(input.gameId);
  if (game === null) return reject("unknown_game");
  const settings =
    input.settings === undefined ? game.defaultSettings : game.parseSettings(input.settings);
  if (settings === null) return reject("invalid_settings");
  const seatCount = input.seatCount === undefined ? game.seats.min : input.seatCount;
  if (!Number.isInteger(seatCount) || seatCount < game.seats.min || seatCount > game.seats.max) {
    return reject("invalid_seat_count");
  }
  const cpuMoveDelayMs = input.cpuMoveDelayMs === undefined ? 1000 : input.cpuMoveDelayMs;
  if (!Number.isInteger(cpuMoveDelayMs) || cpuMoveDelayMs < 0 || cpuMoveDelayMs > 10000) {
    return reject("invalid_cpu_move_delay");
  }
  const settingsJson = encodeJson(settings);
  return changed(
    {
      values: {
        name,
        roomId: input.roomId,
        gameId: game.id,
        rulesVersion: game.rulesVersion,
        settings: JSON.parse(settingsJson),
        seatCount,
        hostId: input.hostId,
        hostLeft: false,
        cpuMoveDelayMs,
      },
      game,
      fixed: null,
      fixedSaved: false,
      rated: null,
      tournament: null,
      seats: Array.from({ length: seatCount }, () => null),
      seatJoinedAt: Array.from({ length: seatCount }, () => null),
      leftSeats: new Set(),
      readySeats: new Set(),
      startsAt: null,
      disconnectedAt: Array.from({ length: seatCount }, () => null),
      droppedSeats: new Set(),
      matchId: null,
      savedMatch: null,
      matchPlayers: [],
      events: [],
      state: null,
    },
    input.hostId,
    { kind: "create", settingsJson },
  );
}

export function createRatedRoom(
  room: LoadedRoom | null,
  input: CreateRatedRoomInput,
  now: number,
): RoomDecision {
  if (room !== null)
    return sameRatedRoom(room, input, now)
      ? ok({ snapshot: makeSnapshot(room, null) })
      : reject("room_exists");
  const game = findGame(input.gameId);
  if (
    game === null ||
    game.rating === "none" ||
    !Array.isArray(input.seats) ||
    input.seats.length !== game.seats.max
  )
    return reject("invalid_rated_room");
  const settings = game.parseSettings(input.settings);
  if (settings === null) return reject("invalid_rated_room");

  const accounts = new Set<PlayerId>();
  const seats: SeatOccupant[] = [];
  const ratedSeats: RatedSeat[] = [];
  const inputs: CreateRatedRoomInput["seats"] = input.seats;
  for (const seat of inputs) {
    if (seat?.kind === "cpu") {
      const tier = ratedCpuTier(game, seat.tierId);
      if (tier === null) return reject("invalid_rated_room");
      seats.push({ kind: "cpu", level: { rated: tier.id } });
      ratedSeats.push({
        accountId: null,
        rating: tier.rating,
        sigma: game.rating === "skill" ? skillPolicy.cpuSigma : null,
        games: null,
      });
    } else if (seat?.kind === "human") {
      const { playerId, rating, sigma, games, record } = seat;
      if (
        typeof playerId !== "string" ||
        playerId.length === 0 ||
        accounts.has(playerId) ||
        !Number.isFinite(rating) ||
        !Number.isInteger(games) ||
        games < 0 ||
        (game.rating === "elo"
          ? sigma !== null
          : sigma === null || !Number.isFinite(sigma) || sigma <= 0)
      ) {
        return reject("invalid_rated_room");
      }
      accounts.add(playerId);
      seats.push({ kind: "human", playerId });
      ratedSeats.push({ accountId: playerId, rating, sigma, games, ...(record ? { record } : {}) });
    } else {
      return reject("invalid_rated_room");
    }
  }
  if (accounts.size === 0) return reject("invalid_rated_room");

  return createFixedRoom(input.roomId, game, settings, seats, now, {
    rated: { seats: ratedSeats, exclusion: null, result: null },
    tournament: null,
  });
}

function createFixedRoom(
  roomId: string,
  game: AnyGame,
  settings: unknown,
  seats: readonly SeatOccupant[],
  now: number,
  mode: { rated: RatedRoom; tournament: null } | { rated: null; tournament: TournamentRoom },
): RoomDecision {
  const settingsJson = encodeJson(settings);
  return changed(
    {
      values: {
        name: mode.rated === null ? "大会" : "レート戦",
        roomId,
        gameId: game.id,
        rulesVersion: game.rulesVersion,
        settings: JSON.parse(settingsJson),
        seatCount: seats.length,
        hostId: null,
        hostLeft: false,
        cpuMoveDelayMs: 1000,
      },
      game,
      fixedSaved: false,
      ...mode,
      fixed: {
        deadlineAt: now + FIXED_DEADLINE_MS,
        startedAt: null,
        abortedAt: null,
        abortReason: null,
        returnees: [],
        releaseRetryAt: null,
        releaseAttempts: 0,
        releasedAt: null,
      },
      seats,
      seatJoinedAt: seats.map(() => now),
      leftSeats: new Set(),
      disconnectedAt: seats.map(() => null),
      readySeats: new Set(),
      startsAt: null,
      droppedSeats: new Set(),
      matchId: null,
      savedMatch: null,
      matchPlayers: [],
      events: [],
      state: null,
    },
    null,
    { kind: "create", settingsJson },
  );
}

/** 応答が失われて呼び直したときは、同じ入力なら今のスナップショットを返す。 */
function sameRatedRoom(room: LoadedRoom, input: CreateRatedRoomInput, now: number): boolean {
  if (room.rated === null) return false;
  const fresh = createRatedRoom(null, input, now);
  const created = fresh.ok ? fresh.value.change?.room : undefined;
  return (
    created?.rated != null &&
    sameFixedRoom(
      room,
      created.values.roomId,
      created.values.gameId,
      created.values.settings,
      created.seats,
    ) &&
    sameJson(room.rated.seats, created.rated.seats)
  );
}

function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function sameFixedRoom(
  room: LoadedRoom,
  roomId: string | null,
  gameId: string,
  settings: unknown,
  seats: readonly (SeatOccupant | null)[],
): boolean {
  return (
    room.values.roomId === roomId &&
    room.values.gameId === gameId &&
    sameJson(room.values.settings, settings) &&
    sameJson(room.tournament?.originalSeats ?? room.seats, seats)
  );
}

export function createTournamentRoom(
  room: LoadedRoom | null,
  input: CreateTournamentRoomInput,
  now: number,
): RoomDecision {
  if (room !== null && room.tournament === null) return reject("room_exists");
  const invalid = room === null ? "invalid_tournament_room" : "room_exists";
  const game = findGame(input.gameId);
  const settingsForClock = tournamentGames.get(input.gameId)?.settings;
  const timeControl = parseTimeControl(input.settings?.timeControl);
  if (
    game === null ||
    settingsForClock === undefined ||
    timeControl === null ||
    typeof input.tournamentId !== "string" ||
    input.tournamentId.length === 0 ||
    !Number.isInteger(input.endsAt) ||
    !Array.isArray(input.seats) ||
    input.seats.length !== game.seats.max
  )
    return reject(invalid);
  const settings = game.parseSettings(settingsForClock(timeControl));
  if (settings === null) return reject(invalid);
  const levelJson = cpuLevelJson(game, input.cpuLevel, true);
  if (levelJson === undefined) return reject(invalid);
  const cpuLevel: unknown = JSON.parse(levelJson);
  const accounts = new Set<PlayerId>();
  const seats: SeatOccupant[] = [];
  for (const seat of input.seats) {
    if (seat?.kind === "cpu") {
      seats.push({ kind: "cpu", level: cpuLevel });
    } else if (
      seat?.kind === "human" &&
      typeof seat.playerId === "string" &&
      seat.playerId.length > 0 &&
      !accounts.has(seat.playerId)
    ) {
      accounts.add(seat.playerId);
      seats.push({ kind: "human", playerId: seat.playerId });
    } else {
      return reject(invalid);
    }
  }
  if (accounts.size === 0) return reject(invalid);

  const { tournamentId, endsAt } = input;
  if (room?.tournament != null) {
    const existing = room.tournament;
    return sameFixedRoom(room, input.roomId, game.id, settings, seats) &&
      existing.tournamentId === tournamentId &&
      existing.endsAt === endsAt &&
      sameJson(existing.cpuLevel, cpuLevel)
      ? ok({ snapshot: makeSnapshot(room, null) })
      : reject("room_exists");
  }
  if (now + FIXED_COUNTDOWN_MS >= endsAt) return reject("tournament_ended");
  return createFixedRoom(input.roomId, game, settings, seats, now, {
    rated: null,
    tournament: {
      tournamentId,
      endsAt,
      cpuLevel,
      originalSeats: seats,
      replaced: [],
      points: null,
    },
  });
}

export function replaceTournamentSeats(
  room: LoadedRoom,
  players: ReadonlySet<PlayerId>,
  now: number,
): LoadedRoom {
  const { tournament } = room;
  if (tournament === null) return room;
  const replaced = [...tournament.replaced];
  const disconnectedAt = [...room.disconnectedAt];
  const seatJoinedAt = [...room.seatJoinedAt];
  const seats = room.seats.map((occupant, seat): SeatOccupant | null => {
    if (occupant?.kind !== "human" || !players.has(occupant.playerId)) return occupant;
    replaced.push(occupant.playerId);
    disconnectedAt[seat] = null;
    seatJoinedAt[seat] = now;
    return { kind: "cpu", level: tournament.cpuLevel };
  });
  return replaced.length === tournament.replaced.length
    ? room
    : { ...room, tournament: { ...tournament, replaced }, seats, disconnectedAt, seatJoinedAt };
}

export function replaceLeavingTournamentPlayer(
  room: LoadedRoom,
  playerId: PlayerId,
  now: number,
): RoomDecision {
  return changed(
    updateCountdown(replaceTournamentSeats(room, new Set([playerId]), now), now),
    playerId,
    { kind: "replaceTournamentSeats" },
  );
}

/** 始まらないまま期限を過ぎ、期限より前に終わる秒読みもないか（ADR 0121 決定 3、5）。 */
export function fixedStartExpired(room: LoadedRoom, now: number): boolean {
  const { fixed, startsAt } = room;
  return (
    fixed !== null &&
    !isStarted(room) &&
    now >= fixed.deadlineAt &&
    (startsAt === null || startsAt > fixed.deadlineAt)
  );
}

/** 大会は秒読みが期限に間に合わなければ、期限の時刻に始める（ADR 0179）。 */
export function tournamentStartAt(fixed: FixedRoom, startsAt: number | null): number {
  return Math.min(startsAt ?? Infinity, fixed.deadlineAt);
}

export function fixedRoomError(room: LoadedRoom): "rated_room" | "tournament_room" {
  return room.tournament === null ? "rated_room" : "tournament_room";
}

export function ratedEntryStatus(
  room: LoadedRoom | null,
  accountId: PlayerId,
  archived: boolean,
  ctx: DecideContext,
): RoomEntryStatus {
  if (room === null) return "room_not_found";
  const { fixed, game, state } = room;
  if (fixed === null || fixed.abortedAt !== null || archived) return "none";
  const seat = room.seats.findIndex(
    (occupant) => occupant?.kind === "human" && occupant.playerId === accountId,
  );
  if (seat === -1) return "none";
  if (room.tournament !== null)
    return tournamentEntryStatus(room, fixed, room.tournament, seat, ctx);
  // 取りやめの Alarm が遅れたり止まったりしても、期限を過ぎた印を片付けられるようにする。
  if (!isStarted(room)) return fixedStartExpired(room, ctx.now) ? "none" : "playing";
  if (game.outcome(state) !== null) return "finished";
  return hasActiveSeat(room, seat, ctx) ? "playing" : "finished";
}

/**
 * 大会では、局から抜けた人と終局のあとの人を `none` と答え、保存を待たずに次の待ち合わせへ入れる。
 * 始まる前は、Alarm が遅れたり止まったりしても、期限の処理で必ず CPU に替わる人（つながっていない人）と、
 * 終わりの時刻までに始まらないルームの人を `none` にする（ADR 0179 決定 5）。
 */
function tournamentEntryStatus(
  room: LoadedRoom,
  fixed: FixedRoom,
  { endsAt }: TournamentRoom,
  seat: Seat,
  ctx: DecideContext,
): RoomEntryStatus {
  if (!isStarted(room)) {
    if (ctx.now >= endsAt && tournamentStartAt(fixed, room.startsAt) >= endsAt) return "none";
    return fixedStartExpired(room, ctx.now) && room.disconnectedAt[seat] !== null
      ? "none"
      : "playing";
  }
  return room.game.outcome(room.state) === null && hasActiveSeat(room, seat, ctx)
    ? "playing"
    : "none";
}

export function hasActiveSeat(room: LoadedRoom, seat: Seat, ctx: DecideContext): boolean {
  return (
    !room.leftSeats.has(seat) &&
    !room.droppedSeats.has(seat) &&
    room.game.forfeit(room.state, seat, "left", ctx).length > 0
  );
}

export function joinRoom(
  room: LoadedRoom | null,
  { playerId, seat }: { readonly playerId: PlayerId; readonly seat?: Seat },
  now: number,
): RoomDecision {
  if (room === null) return reject("room_not_found");
  if (room.fixed !== null) return reject(fixedRoomError(room));
  if (isStarted(room)) return reject("already_started");
  const seated = seatOf(room, playerId);
  if (seated !== null) {
    if (seat !== undefined && seat !== seated) return reject("already_seated");
    return ok({ snapshot: makeSnapshot(room, playerId) });
  }

  const open = openSeat(room, seat);
  if (!open.ok) return open;
  return changeSeat(room, playerId, open.value, { kind: "human", playerId }, now);
}

export function leaveRoom(
  room: LoadedRoom | null,
  playerId: PlayerId,
  ctx: DecideContext,
): RoomDecision {
  if (room === null) return reject("room_not_found");
  const seat = seatOf(room, playerId);
  if (seat === null) return ok({ snapshot: makeSnapshot(room, playerId) });

  const started = isStarted(room);
  const { game, state } = room;
  const eventsJson =
    started && game.outcome(state) === null
      ? game.forfeit(state, seat, "left", ctx).map(encodeJson)
      : [];
  return changed(
    updateCountdown(
      settleHost({
        ...applyEvents(room, eventsJson, state),
        values: {
          ...room.values,
          hostLeft: room.values.hostLeft || room.values.hostId === playerId,
        },
        seats: started ? room.seats : room.seats.with(seat, null),
        seatJoinedAt: started ? room.seatJoinedAt : room.seatJoinedAt.with(seat, null),
        disconnectedAt: room.disconnectedAt.with(seat, null),
        leftSeats: started ? new Set([...room.leftSeats, seat]) : room.leftSeats,
        readySeats: new Set([...room.readySeats].filter((readySeat) => readySeat !== seat)),
      }),
      ctx.now,
    ),
    playerId,
    {
      kind: "leave",
      seat,
      removeSeat: !started,
      previousCount: room.events.length,
      eventsJson,
    },
  );
}

function openSeat(room: LoadedRoom, seat: Seat | undefined): RoomResult<Seat> {
  if (seat === undefined) {
    const first = room.seats.indexOf(null);
    return first === -1 ? reject("room_full") : ok(first);
  }
  if (!Number.isInteger(seat) || seat < 0 || seat >= room.values.seatCount) {
    return reject("invalid_seat");
  }
  return room.seats[seat] === null ? ok(seat) : reject("seat_taken");
}

function changeSeat(
  room: LoadedRoom,
  playerId: PlayerId,
  seat: Seat,
  occupant: SeatOccupant | null,
  now: number,
): RoomDecision {
  return changed(
    updateCountdown(
      settleHost({
        ...room,
        seats: room.seats.with(seat, occupant),
        seatJoinedAt: room.seatJoinedAt.with(seat, occupant === null ? null : now),
      }),
      now,
    ),
    playerId,
    { kind: "seat", seat, occupant },
  );
}

/** ホストの操作をしてよいか。退室したホスト（移す先を待つ間を含む）はホストとして扱わない。 */
function isHost(room: LoadedRoom, playerId: PlayerId): boolean {
  return playerId === room.values.hostId && !room.values.hostLeft;
}

function waitingHost(room: LoadedRoom | null, playerId: PlayerId): RoomResult<LoadedRoom> {
  if (room === null) return reject("room_not_found");
  if (room.fixed !== null) return reject(fixedRoomError(room));
  if (!isHost(room, playerId)) return reject("not_host");
  if (isStarted(room)) return reject("already_started");
  return ok(room);
}

export function updateRoomSettings(
  room: LoadedRoom | null,
  input: { playerId: PlayerId; name: string; settings: unknown },
  now: number,
): RoomDecision {
  const waiting = waitingHost(room, input.playerId);
  if (!waiting.ok) return waiting;
  room = waiting.value;
  const name = parseRoomName(input.name);
  if (name === null) return reject("invalid_room_name");
  const settings = room.game.parseSettings(input.settings);
  if (settings === null) return reject("invalid_settings");
  const settingsJson = encodeJson(settings);
  const previousSettings = room.game.parseSettings(room.values.settings) ?? room.values.settings;
  const settingsChanged = settingsJson !== encodeJson(previousSettings);
  if (!settingsChanged && name === room.values.name)
    return ok({ snapshot: makeSnapshot(room, input.playerId) });

  const next = { ...room, values: { ...room.values, name } };
  if (settingsChanged) {
    next.values.settings = JSON.parse(settingsJson);
    next.readySeats = new Set();
  }
  return changed(settingsChanged ? updateCountdown(next, now) : next, input.playerId, {
    kind: "settings",
    settingsJson: settingsChanged ? settingsJson : encodeJson(room.values.settings),
  });
}

function cpuLevelJson(game: AnyGame, level: unknown, allowRated = false): string | undefined {
  try {
    const json = JSON.stringify(level);
    if (json === undefined) return undefined;
    if (allowRated && typeof level === "object" && level !== null && "rated" in level) {
      return typeof level.rated === "string" && ratedCpuTier(game, level.rated) !== null
        ? json
        : undefined;
    }
    return game.cpu?.levels.some((allowed) => JSON.stringify(allowed) === json) ? json : undefined;
  } catch {
    return undefined;
  }
}

export function addCpuToRoom(
  room: LoadedRoom | null,
  {
    playerId,
    seat,
    level,
  }: { readonly playerId: PlayerId; readonly seat?: Seat; readonly level: unknown },
  now: number,
): RoomDecision {
  const waiting = waitingHost(room, playerId);
  if (!waiting.ok) return waiting;
  const { cpu } = waiting.value.game;
  if (cpu === undefined) return reject("cpu_unavailable");
  const levelJson = cpuLevelJson(waiting.value.game, level);
  if (levelJson === undefined) return reject("invalid_cpu_level");
  const open = openSeat(waiting.value, seat);
  if (!open.ok) return open;
  return changeSeat(
    waiting.value,
    playerId,
    open.value,
    {
      kind: "cpu",
      level: JSON.parse(levelJson),
    },
    now,
  );
}

export function removeCpuFromRoom(
  room: LoadedRoom | null,
  { playerId, seat }: { readonly playerId: PlayerId; readonly seat: Seat },
  now: number,
): RoomDecision {
  const waiting = waitingHost(room, playerId);
  if (!waiting.ok) return waiting;
  if (!Number.isInteger(seat) || waiting.value.seats[seat]?.kind !== "cpu") {
    return reject("not_cpu_seat");
  }
  return changeSeat(waiting.value, playerId, seat, null, now);
}

export function setReady(
  room: LoadedRoom | null,
  { playerId, ready }: { readonly playerId: PlayerId; readonly ready: boolean },
  now: number,
): RoomDecision {
  if (room === null) return reject("room_not_found");
  if (room.fixed !== null) return reject(fixedRoomError(room));
  const seat = seatOf(room, playerId);
  if (seat === null) return reject("not_seated");
  if (isStarted(room)) return reject("already_started");
  if (room.readySeats.has(seat) === ready) return ok({ snapshot: makeSnapshot(room, playerId) });

  const readySeats = new Set(room.readySeats);
  if (ready) readySeats.add(seat);
  else readySeats.delete(seat);
  return changed(updateCountdown({ ...room, readySeats }, now), playerId, {
    kind: "ready",
    seat,
    ready,
  });
}

export function removePlayerFromRoom(
  room: LoadedRoom | null,
  { playerId, seat }: { readonly playerId: PlayerId; readonly seat: Seat },
  now: number,
): RoomDecision {
  const waiting = waitingHost(room, playerId);
  if (!waiting.ok) return waiting;
  const current = waiting.value;
  if (!Number.isInteger(seat) || seat < 0 || seat >= current.seats.length) {
    return reject("not_player_seat");
  }
  const occupant = current.seats[seat];
  if (occupant?.kind !== "human") return reject("not_player_seat");
  if (occupant.playerId === playerId) return reject("invalid_seat");

  const readySeats = new Set(current.readySeats);
  readySeats.delete(seat);
  return changed(
    updateCountdown(
      {
        ...current,
        seats: current.seats.with(seat, null),
        seatJoinedAt: current.seatJoinedAt.with(seat, null),
        disconnectedAt: current.disconnectedAt.with(seat, null),
        readySeats,
      },
      now,
    ),
    playerId,
    { kind: "removePlayer", seat },
  );
}

export function startRoom(
  room: LoadedRoom,
  ctx: DecideContext,
  matchId: string,
): RoomDecision | null {
  if (room.startsAt === null || room.startsAt > ctx.now || !canStart(room)) return null;
  const matchPlayers = room.seats.filter((player) => player !== null);
  const state = room.game.initialState(room.values.settings, room.values.seatCount);
  return withEvents(
    {
      ...room,
      matchId,
      savedMatch: null,
      matchPlayers,
      fixed: room.fixed === null ? null : { ...room.fixed, startedAt: ctx.now },
      readySeats: new Set(),
      startsAt: null,
      // 待機中から続く切断は、開始の時刻から猶予を数え直す（ADR 0044 決定 5）。
      disconnectedAt: room.disconnectedAt.map((at) => (at === null ? null : ctx.now)),
      droppedSeats: new Set(),
    },
    null,
    room.game.setup(state, ctx),
    state,
    matchId,
  );
}

function playingSeat(room: LoadedRoom, playerId: PlayerId): RoomResult<Seat> {
  if (room.fixed?.abortedAt != null) return reject(fixedRoomError(room));
  if (!isStarted(room)) return reject("not_started");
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
  version?: string,
): RoomDecision {
  if (room === null) return reject("room_not_found");
  const seat = playingSeat(room, playerId);
  if (!seat.ok) return seat;
  return actAtSeat(room, seat.value, playerId, action, ctx, version);
}

export function actAsCpu(
  room: LoadedRoom,
  seat: Seat,
  action: unknown,
  ctx: DecideContext,
  version: string,
): RoomDecision {
  if (room.game.outcome(room.state) !== null) return reject("game_finished");
  return actAtSeat(room, seat, null, action, ctx, version);
}

function actAtSeat(
  room: LoadedRoom,
  seat: Seat,
  playerId: PlayerId | null,
  action: unknown,
  ctx: DecideContext,
  version: string | undefined,
): RoomDecision {
  const { game, state } = room;
  const parsed = game.parseAction(action);
  if (parsed === null) return reject("invalid_action");
  if (room.fixed !== null && game.ratedRejects?.(parsed)) return reject(fixedRoomError(room));

  if (version !== undefined && version !== gameVersion(game.view(state, { kind: "seat", seat }))) {
    return reject("stale");
  }

  const decision = game.decide(state, seat, parsed, ctx);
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
  if (!isStarted(room)) return reject("not_started");
  const { gameId, rulesVersion, settings, seatCount } = room.values;
  return ok({
    gameId,
    rulesVersion,
    settings,
    seatCount,
    events: room.events,
    players: room.matchPlayers,
  });
}
