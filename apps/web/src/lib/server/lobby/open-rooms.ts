import type { PlayerId } from "@tetraboard/realtime-api";
import type { OpenRoom } from "#lib/lobby/open-rooms.ts";
import { parseSavedSettings } from "./rules";

type IndexedSeat = { kind: "human"; playerId: PlayerId } | { kind: "cpu" } | null;
type Row = {
  room_id: string;
  game_id: string;
  name: string;
  status: OpenRoom["status"];
  open_seats: number;
  seats: string;
  host_id: string;
  settings: string;
  mine: number;
};

export async function readOpenRooms(
  db: D1Database,
  accountId: PlayerId | null,
  game: string | readonly string[],
): Promise<OpenRoom[]> {
  const lobby = typeof game !== "string";
  const query = db.prepare(`
    SELECT room_id, game_id, name, status, open_seats, seats, host_id, settings,
      EXISTS (
        SELECT 1 FROM json_each(seats) AS seat
        WHERE seat.value ->> 'kind' = 'human' AND seat.value ->> 'playerId' = ?
      ) AS mine
    FROM open_rooms
    WHERE listed = 1 AND ${lobby ? "status = 'waiting' AND open_seats > 0 AND game_id IN (SELECT value FROM json_each(?))" : "game_id = ?"}
    ORDER BY CASE WHEN mine THEN 0 WHEN status = 'playing' THEN 3 WHEN open_seats = 0 THEN 2 ELSE 1 END,
      updated_at DESC, room_id
    LIMIT ?
  `);
  const { results } = await query
    .bind(accountId, lobby ? JSON.stringify(game) : game, lobby ? 4 : 50)
    .all<Row>();

  return results.flatMap((row) => {
    const settings = parseSavedSettings(row.game_id, JSON.parse(row.settings));
    if (settings === null) return [];
    const seats = (JSON.parse(row.seats) as IndexedSeat[]).map((seat) => ({
      kind: seat?.kind ?? ("empty" as const),
      host: seat?.kind === "human" && seat.playerId === row.host_id,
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
        mode: settings.mode,
        timeControl: settings.timeControl,
      },
    ];
  });
}
