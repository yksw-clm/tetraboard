import type { Seat } from "@tetraboard/game-core";
import type { PlayerId, SeatOccupant } from "@tetraboard/realtime-api";
import type { RoomValues } from "./room.ts";

export function readRoom(sql: SqlStorage): RoomValues | null {
  const [row] = sql.exec<{
    name: string;
    room_id: string | null;
    game_id: string;
    rules_version: number;
    settings: string;
    seat_count: number;
    host_id: string;
    cpu_move_delay_ms: number;
  }>(
    "SELECT name, room_id, game_id, rules_version, settings, seat_count, host_id, cpu_move_delay_ms FROM room WHERE id = 1",
  );
  if (row === undefined) return null;
  return {
    name: row.name,
    roomId: row.room_id,
    gameId: row.game_id,
    rulesVersion: row.rules_version,
    settings: JSON.parse(row.settings),
    seatCount: row.seat_count,
    hostId: row.host_id,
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

export function readSeats(sql: SqlStorage, seatCount: number): readonly (SeatOccupant | null)[] {
  const seats = Array.from<SeatOccupant | null>({ length: seatCount }).fill(null);
  for (const row of sql.exec<OccupantRow & { seat: Seat }>(
    "SELECT seat, kind, player_id, cpu_level FROM seats",
  )) {
    if (seats[row.seat] === undefined) throw new Error(`保存した席の番号が範囲外: ${row.seat}`);
    seats[row.seat] = decodeOccupant(row);
  }
  return seats;
}

export function readEvents(sql: SqlStorage): readonly unknown[] {
  return sql
    .exec<{ event: string }>("SELECT event FROM events ORDER BY seq")
    .toArray()
    .map(({ event }): unknown => JSON.parse(event));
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
    room.hostId,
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
