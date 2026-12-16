import type { Seat } from "@tetraboard/game-core";
import type { PlayerId } from "@tetraboard/realtime-api";
import type { RoomValues } from "./room.ts";

export function readRoom(sql: SqlStorage): RoomValues | null {
  const [row] = sql.exec<{
    room_id: string | null;
    game_id: string;
    rules_version: number;
    settings: string;
    seat_count: number;
    host_id: string;
  }>(
    "SELECT room_id, game_id, rules_version, settings, seat_count, host_id FROM room WHERE id = 1",
  );
  if (row === undefined) return null;
  return {
    roomId: row.room_id,
    gameId: row.game_id,
    rulesVersion: row.rules_version,
    settings: JSON.parse(row.settings),
    seatCount: row.seat_count,
    hostId: row.host_id,
  };
}

export function readSeats(sql: SqlStorage, seatCount: number): readonly (PlayerId | null)[] {
  const seats = Array.from<PlayerId | null>({ length: seatCount }).fill(null);
  for (const row of sql.exec<{ seat: Seat; player_id: PlayerId }>(
    "SELECT seat, player_id FROM seats",
  )) {
    if (seats[row.seat] === undefined) throw new Error(`保存した席の番号が範囲外: ${row.seat}`);
    seats[row.seat] = row.player_id;
  }
  return seats;
}

export function readEvents(sql: SqlStorage): readonly unknown[] {
  return sql
    .exec<{ event: string }>("SELECT event FROM events ORDER BY seq")
    .toArray()
    .map(({ event }): unknown => JSON.parse(event));
}

export function readMatchPlayers(sql: SqlStorage): readonly PlayerId[] {
  return sql
    .exec<{ player_id: PlayerId }>("SELECT player_id FROM match_players ORDER BY seat")
    .toArray()
    .map(({ player_id }) => player_id);
}

export function insertRoom(
  sql: SqlStorage,
  room: RoomValues,
  settingsJson: string,
  now: number,
): void {
  sql.exec(
    "INSERT INTO room (id, room_id, game_id, rules_version, settings, seat_count, host_id, created_at) VALUES (1, ?, ?, ?, ?, ?, ?, ?)",
    room.roomId,
    room.gameId,
    room.rulesVersion,
    settingsJson,
    room.seatCount,
    room.hostId,
    now,
  );
}

export function insertSeat(sql: SqlStorage, seat: Seat, playerId: PlayerId, now: number): void {
  sql.exec("INSERT INTO seats (seat, player_id, joined_at) VALUES (?, ?, ?)", seat, playerId, now);
}

export function insertMatchPlayers(sql: SqlStorage, players: readonly PlayerId[]): void {
  for (const [seat, playerId] of players.entries()) {
    sql.exec("INSERT INTO match_players (seat, player_id) VALUES (?, ?)", seat, playerId);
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
