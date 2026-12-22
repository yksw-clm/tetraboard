import type { Seat } from "@tetraboard/game-core";
import type { PlayerId, SeatOccupant } from "@tetraboard/realtime-api";
import type { LoadedRoom, RatedRoom, RatedSeat, RoomValues } from "./room.ts";

export function readRoom(sql: SqlStorage): RoomValues | null {
  const [row] = sql.exec<{
    name: string;
    room_id: string | null;
    game_id: string;
    rules_version: number;
    settings: string;
    seat_count: number;
    host_id: string;
    host_left: number;
    cpu_move_delay_ms: number;
  }>(
    "SELECT name, room_id, game_id, rules_version, settings, seat_count, host_id, host_left, cpu_move_delay_ms FROM room WHERE id = 1",
  );
  if (row === undefined) return null;
  return {
    name: row.name,
    roomId: row.room_id,
    gameId: row.game_id,
    rulesVersion: row.rules_version,
    settings: JSON.parse(row.settings),
    seatCount: row.seat_count,
    hostId: row.host_id || null,
    hostLeft: row.host_left === 1,
    cpuMoveDelayMs: row.cpu_move_delay_ms,
  };
}

type OccupantRow =
  | { kind: "human"; player_id: PlayerId; cpu_level: null }
  | { kind: "cpu"; player_id: null; cpu_level: string };

function decodeOccupant(row: OccupantRow): SeatOccupant {
  return row.kind === "human"
    ? { kind: "human", playerId: row.player_id }
    : { kind: "cpu", level: JSON.parse(row.cpu_level) };
}

function occupantColumns(occupant: SeatOccupant): [string, string | null, string | null] {
  return occupant.kind === "human"
    ? [occupant.kind, occupant.playerId, null]
    : [occupant.kind, null, JSON.stringify(occupant.level)];
}

export function readSeats(
  sql: SqlStorage,
  seatCount: number,
): Pick<LoadedRoom, "seats" | "seatJoinedAt" | "leftSeats" | "disconnectedAt" | "readySeats"> {
  const seats = Array.from<SeatOccupant | null>({ length: seatCount }).fill(null);
  const seatJoinedAt = Array.from<number | null>({ length: seatCount }).fill(null);
  const disconnectedAt = Array.from<number | null>({ length: seatCount }).fill(null);
  const leftSeats = new Set<Seat>();
  const readySeats = new Set<Seat>();
  for (const row of sql.exec<
    OccupantRow & {
      seat: Seat;
      joined_at: number;
      left_at: number | null;
      ready_at: number | null;
      disconnected_at: number | null;
    }
  >(
    "SELECT seat, kind, player_id, cpu_level, joined_at, left_at, disconnected_at, ready_at FROM seats",
  )) {
    if (seats[row.seat] === undefined) throw new Error(`保存した席の番号が範囲外: ${row.seat}`);
    seats[row.seat] = decodeOccupant(row);
    seatJoinedAt[row.seat] = row.joined_at;
    if (row.left_at !== null) leftSeats.add(row.seat);
    else {
      disconnectedAt[row.seat] = row.disconnected_at;
      if (row.kind === "human" && row.ready_at !== null) readySeats.add(row.seat);
    }
  }
  return { seats, seatJoinedAt, leftSeats, disconnectedAt, readySeats };
}

export function readStartsAt(sql: SqlStorage): number | null {
  return sql.exec<{ starts_at: number | null }>("SELECT starts_at FROM room").one().starts_at;
}

export function readEvents(sql: SqlStorage): readonly unknown[] {
  return sql
    .exec<{ event: string }>("SELECT event FROM events ORDER BY seq")
    .toArray()
    .map(({ event }): unknown => JSON.parse(event));
}

/** 今の対局で、切断の脱落を処理した席。対局ごとの席の表に持ち、次の対局では残らない。 */
export function readDroppedSeats(sql: SqlStorage): ReadonlySet<Seat> {
  return new Set(
    sql
      .exec<{ seat: Seat }>("SELECT seat FROM match_players WHERE dropped_at IS NOT NULL")
      .toArray()
      .map(({ seat }) => seat),
  );
}

export function readMatchPlayers(sql: SqlStorage): readonly SeatOccupant[] {
  return sql
    .exec<OccupantRow>("SELECT kind, player_id, cpu_level FROM match_players ORDER BY seat")
    .toArray()
    .map(decodeOccupant);
}

export function insertRoom(
  sql: SqlStorage,
  room: RoomValues,
  settingsJson: string,
  now: number,
): void {
  sql.exec(
    "INSERT INTO room (id, room_id, game_id, rules_version, settings, seat_count, host_id, created_at, cpu_move_delay_ms, name) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    room.roomId,
    room.gameId,
    room.rulesVersion,
    settingsJson,
    room.seatCount,
    room.hostId ?? "",
    now,
    room.cpuMoveDelayMs,
    room.name,
  );
}

export function writeSeat(
  sql: SqlStorage,
  seat: Seat,
  occupant: SeatOccupant | null,
  now: number,
): void {
  if (occupant === null) {
    sql.exec("DELETE FROM seats WHERE seat = ?", seat);
    return;
  }
  sql.exec(
    "INSERT INTO seats (seat, joined_at, kind, player_id, cpu_level) VALUES (?, ?, ?, ?, ?)",
    seat,
    now,
    ...occupantColumns(occupant),
  );
}

export function writeDeparture(
  sql: SqlStorage,
  seat: Seat,
  removeSeat: boolean,
  now: number,
): void {
  if (removeSeat) writeSeat(sql, seat, null, now);
  else sql.exec("UPDATE seats SET left_at = ?, disconnected_at = NULL WHERE seat = ?", now, seat);
}

export function insertMatchPlayers(sql: SqlStorage, players: readonly SeatOccupant[]): void {
  for (const [seat, occupant] of players.entries()) {
    sql.exec(
      "INSERT INTO match_players (seat, kind, player_id, cpu_level) VALUES (?, ?, ?, ?)",
      seat,
      ...occupantColumns(occupant),
    );
  }
}

export function appendEvents(
  sql: SqlStorage,
  previousCount: number,
  eventsJson: readonly string[],
): void {
  for (const [index, eventJson] of eventsJson.entries()) {
    sql.exec("INSERT INTO events (seq, event) VALUES (?, ?)", previousCount + index + 1, eventJson);
  }
}

export function readRatedRoom(sql: SqlStorage): RatedRoom | null {
  const row = sql
    .exec<{
      deadline_at: number;
      started_at: number | null;
      aborted_at: number | null;
      abort_reason: RatedRoom["abortReason"];
      returnees: string | null;
      release_retry_at: number | null;
      release_attempts: number;
      released_at: number | null;
      exclusion: RatedRoom["exclusion"];
      result: string | null;
    }>("SELECT * FROM rated WHERE id = 1")
    .toArray()[0];
  if (row === undefined) return null;
  return {
    deadlineAt: row.deadline_at,
    startedAt: row.started_at,
    abortedAt: row.aborted_at,
    abortReason: row.abort_reason,
    returnees: row.returnees === null ? [] : (JSON.parse(row.returnees) as PlayerId[]),
    releaseRetryAt: row.release_retry_at,
    releaseAttempts: row.release_attempts,
    releasedAt: row.released_at,
    exclusion: row.exclusion,
    result: row.result === null ? null : (JSON.parse(row.result) as RatedRoom["result"]),
    seats: sql
      .exec<RatedSeat>(
        "SELECT account_id AS accountId, rating, sigma, games FROM rated_seats ORDER BY seat",
      )
      .toArray(),
  };
}

export function insertRatedRoom(sql: SqlStorage, rated: RatedRoom): void {
  sql.exec("INSERT INTO rated (id, deadline_at) VALUES (1, ?)", rated.deadlineAt);
  for (const [seat, { accountId, rating, sigma, games }] of rated.seats.entries()) {
    sql.exec(
      "INSERT INTO rated_seats VALUES (?, ?, ?, ?, ?)",
      seat,
      accountId,
      rating,
      sigma,
      games,
    );
  }
}
