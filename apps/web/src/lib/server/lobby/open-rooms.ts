import { activeHumanSeatSql, type IndexedSeat, type PlayerId } from "@tetraboard/realtime-api";
import type { OpenRoom } from "#lib/lobby/open-rooms.ts";
import { loadPlayers } from "#lib/server/profile/players.ts";
import { parseSavedSettings } from "./rules";

type Row = {
  room_id: string;
  game_id: string;
  name: string;
  status: OpenRoom["status"];
  open_seats: number;
  seats: string;
  host_id: string;
  rated: number;
  settings: string;
  mine: number;
};

export function openRoomsStatement(
  db: D1Database,
  accountId: PlayerId | null,
  game: string | readonly string[],
): D1PreparedStatement {
  const lobby = typeof game !== "string";
  const gameFilter = lobby ? "game_id IN (SELECT value FROM json_each(?2))" : "game_id = ?2";
  const hasHuman = activeHumanSeatSql("open_rooms.seats");
  const publicStatus = lobby
    ? `(status = 'waiting' AND open_seats > 0) OR (status = 'playing' AND ${hasHuman})`
    : `status = 'waiting' OR ${hasHuman}`;
  const query = db.prepare(`
    WITH own_rooms AS (
      SELECT room_id FROM open_room_seats WHERE account_id = ?1
    ), rooms AS (
      SELECT open_rooms.*, 1 AS mine
      FROM own_rooms JOIN open_rooms USING (room_id)
      WHERE ${gameFilter}
      UNION ALL
      SELECT open_rooms.*, 0 AS mine
      FROM open_rooms
      WHERE listed = 1 AND ${gameFilter}
        AND (${publicStatus})
        AND room_id NOT IN (SELECT room_id FROM own_rooms)
    )
    SELECT room_id, game_id, name, status, open_seats, seats, host_id, settings, mine, rated
    FROM rooms
    ORDER BY CASE WHEN mine THEN 0 WHEN status = 'playing' THEN 3 WHEN open_seats = 0 THEN 2 ELSE 1 END,
      updated_at DESC, room_id
    LIMIT ?3
  `);
  return query.bind(accountId, lobby ? JSON.stringify(game) : game, lobby ? 4 : 50);
}

export async function readOpenRoomRows(
  db: D1Database,
  rows: readonly unknown[],
): Promise<OpenRoom[]> {
  const rooms = (rows as readonly Row[]).map((row) => ({
    ...row,
    seats: JSON.parse(row.seats) as IndexedSeat[],
  }));
  const players = await loadPlayers(
    db,
    rooms.flatMap(({ seats }) =>
      seats.flatMap((seat) => (seat?.kind === "human" ? [seat.playerId] : [])),
    ),
  );
  return rooms.flatMap((row) => {
    const settings = parseSavedSettings(row.game_id, JSON.parse(row.settings));
    if (settings === null) return [];
    const seats = row.seats.map((seat) => ({
      kind: seat?.kind ?? ("empty" as const),
      ...(seat?.kind === "human" ? { avatar: players.get(seat.playerId)?.avatar } : {}),
      host: row.rated === 0 && seat?.kind === "human" && seat.playerId === row.host_id,
    }));
    return [
      {
        roomId: row.room_id,
        gameId: row.game_id,
        name: row.name,
        status: row.status,
        openSeats: row.open_seats,
        mine: row.mine === 1,
        seats,
        ...("mode" in settings ? { mode: settings.mode } : {}),
        timeControl: settings.timeControl,
      },
    ];
  });
}

export async function readOpenRooms(
  db: D1Database,
  accountId: PlayerId | null,
  game: string | readonly string[],
): Promise<OpenRoom[]> {
  const { results } = await openRoomsStatement(db, accountId, game).all();
  return readOpenRoomRows(db, results);
}
