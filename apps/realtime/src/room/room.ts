import type { RatingChange, RatingExclusion } from "@tetraboard/rating-store";
import { ratedCpuTier } from "@tetraboard/game-core";
import { publicEloRating, publicSkillRating, skillPolicy } from "@tetraboard/rating/public";
import type { DecideContext, Seat } from "@tetraboard/game-core";
import { gameVersion, parseRoomName } from "@tetraboard/realtime-api";
import type {
  CreateRatedRoomInput,
  CreateRoomInput,
  RoomEntryStatus,
  PlayerId,
  RoomErrorCode,
  RoomRecord,
  RoomResult,
  RoomSnapshot,
  SeatOccupant,
} from "@tetraboard/realtime-api";
import { findGame, type AnyGame } from "../games.ts";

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
export const RATED_COUNTDOWN_MS = 5000;
const RATED_DEADLINE_MS = 30_000;
const PLAYING_DISCONNECT_MS = 60_000;
const OUTSIDE_PLAY_DISCONNECT_MS = 180_000;

export type RatedSeat = {
  readonly accountId: PlayerId | null;
  readonly rating: number;
  readonly sigma: number | null;
  readonly games: number | null;
};

export interface RatedRoom {
  readonly deadlineAt: number;
  readonly startedAt: number | null;
  readonly abortedAt: number | null;
  readonly abortReason: "deadline" | "left" | "paused" | null;
  readonly returnees: readonly PlayerId[];
  readonly releaseRetryAt: number | null;
  readonly releaseAttempts: number;
  readonly releasedAt: number | null;
  readonly seats: readonly RatedSeat[];
  readonly exclusion: RatingExclusion | null;
  readonly result: readonly (RatingChange | null)[] | null;
}

export interface LoadedRoom {
  readonly ratedSaved: boolean;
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

function isStarted(room: LoadedRoom): boolean {
  return room.matchPlayers.length > 0;
}

export function canStart(room: LoadedRoom): boolean {
  if (room.rated !== null) {
    return (
      !isStarted(room) &&
      room.rated.abortedAt === null &&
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
  const countdown = room.rated === null ? COUNTDOWN_MS : RATED_COUNTDOWN_MS;
  const startsAt = canStart(room) ? (room.startsAt ?? now + countdown) : null;
  return startsAt === room.startsAt ? room : { ...room, startsAt };
}

export function disconnectedSeats(room: LoadedRoom): readonly Seat[] {
  return room.disconnectedAt.flatMap((at, seat) => (at === null ? [] : [seat]));
}

function makeSnapshot(room: LoadedRoom, playerId: PlayerId | null): RoomSnapshot {
  const { values, state, seats, game, rated } = room;
  const publicRating = game.rating === "elo" ? publicEloRating : publicSkillRating;
  const yourSeat = seatOf(room, playerId);
  const started = isStarted(room);
  const outcome = started ? game.outcome(state) : null;
  const view = started
    ? game.view(state, yourSeat === null ? { kind: "spectator" } : { kind: "seat", seat: yourSeat })
    : null;
  return {
    name: values.name,
    gameId: values.gameId,
    settings: values.settings,
    hostId: values.hostId,
    rated:
      rated === null
        ? null
        : {
            startDeadline: started || rated.abortedAt !== null ? null : rated.deadlineAt,
            aborted: rated.abortedAt !== null,
            saved: room.ratedSaved,
            seats: rated.seats.map(({ rating, games }) => ({
              rating: publicRating(rating),
              games,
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
      started || room.rated !== null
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
  if (room.rated !== null && !isStarted(room)) return { playing: false, seats: [] };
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
      ratedSaved: false,
      rated: null,
      seats: Array.from({ length: seatCount }, () => null),
      seatJoinedAt: Array.from({ length: seatCount }, () => null),
      leftSeats: new Set(),
      readySeats: new Set(),
      startsAt: null,
      disconnectedAt: Array.from({ length: seatCount }, () => null),
      droppedSeats: new Set(),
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
      const { playerId, rating, sigma, games } = seat;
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
      ratedSeats.push({ accountId: playerId, rating, sigma, games });
    } else {
      return reject("invalid_rated_room");
    }
  }
  if (accounts.size === 0) return reject("invalid_rated_room");

  const settingsJson = encodeJson(settings);
  return changed(
    {
      values: {
        name: "レート戦",
        roomId: input.roomId,
        gameId: game.id,
        rulesVersion: game.rulesVersion,
        settings: JSON.parse(settingsJson),
        seatCount: seats.length,
        hostId: null,
        hostLeft: false,
        cpuMoveDelayMs: 1000,
      },
      game,
      ratedSaved: false,
      rated: {
        deadlineAt: now + RATED_DEADLINE_MS,
        startedAt: null,
        abortedAt: null,
        abortReason: null,
        returnees: [],
        releaseRetryAt: null,
        releaseAttempts: 0,
        releasedAt: null,
        seats: ratedSeats,
        exclusion: null,
        result: null,
      },
      seats,
      seatJoinedAt: seats.map(() => now),
      leftSeats: new Set(),
      disconnectedAt: seats.map(() => null),
      readySeats: new Set(),
      startsAt: null,
      droppedSeats: new Set(),
      matchPlayers: [],
      events: [],
      state: null,
    },
    null,
    { kind: "create", settingsJson },
  );
}

/**
 * 応答が失われて待ち行列が呼び直したときは、同じ入力なら作ったルームをそのまま返す（ADR 0121 決定 1）。
 * 期限と取りやめの状態は最初に作ったときのまま。
 */
function sameRatedRoom(room: LoadedRoom, input: CreateRatedRoomInput, now: number): boolean {
  if (room.rated === null) return false;
  const fresh = createRatedRoom(null, input, now);
  const created = fresh.ok ? fresh.value.change?.room : undefined;
  if (created?.rated == null) return false;
  return (
    room.values.roomId === created.values.roomId &&
    room.values.gameId === created.values.gameId &&
    JSON.stringify(room.values.settings) === JSON.stringify(created.values.settings) &&
    JSON.stringify(room.seats) === JSON.stringify(created.seats) &&
    JSON.stringify(room.rated.seats) === JSON.stringify(created.rated.seats)
  );
}

/** 始まらないまま期限を過ぎ、期限より前に終わる秒読みもないか（ADR 0121 決定 3、5）。 */
export function ratedStartExpired(room: LoadedRoom, now: number): boolean {
  const { rated, startsAt } = room;
  return (
    rated !== null &&
    !isStarted(room) &&
    now >= rated.deadlineAt &&
    (startsAt === null || startsAt > rated.deadlineAt)
  );
}

export function ratedEntryStatus(
  room: LoadedRoom | null,
  accountId: PlayerId,
  archived: boolean,
  ctx: DecideContext,
): RoomEntryStatus {
  if (room === null) return "room_not_found";
  const { rated, game, state } = room;
  if (rated === null || rated.abortedAt !== null || archived) return "none";
  const seat = rated.seats.findIndex(({ accountId: id }) => id === accountId);
  if (seat === -1) return "none";
  // 取りやめの Alarm が遅れたり止まったりしても、期限を過ぎた印を片付けられるようにする。
  if (!isStarted(room)) return ratedStartExpired(room, ctx.now) ? "none" : "playing";
  if (game.outcome(state) !== null) return "finished";
  return hasActiveRatedSeat(room, seat, ctx) ? "playing" : "finished";
}

export function hasActiveRatedSeat(room: LoadedRoom, seat: Seat, ctx: DecideContext): boolean {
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
  if (room.rated !== null) return reject("rated_room");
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
  if (room.rated !== null) return reject("rated_room");
  if (!isHost(room, playerId)) return reject("not_host");
  if (isStarted(room)) return reject("already_started");
  return ok(room);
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
  let levelJson: string | undefined;
  try {
    levelJson = JSON.stringify(level);
  } catch {
    return reject("invalid_cpu_level");
  }
  if (
    levelJson === undefined ||
    !cpu.levels.some((allowed) => JSON.stringify(allowed) === levelJson)
  ) {
    return reject("invalid_cpu_level");
  }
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
  if (room.rated !== null) return reject("rated_room");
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
      matchPlayers,
      rated: room.rated === null ? null : { ...room.rated, startedAt: ctx.now },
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
  if (room.rated?.abortedAt != null) return reject("rated_room");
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
  if (room.rated !== null && game.ratedRejects?.(parsed)) return reject("rated_room");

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
