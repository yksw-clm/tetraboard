import type { LoadedRoom } from "./room.ts";

export async function writeOpenRoom(
  db: D1Database,
  room: LoadedRoom,
  listed: number,
  remove: boolean,
  now: number,
): Promise<void> {
  const { roomId, gameId, name, settings, hostId } = room.values;
  if (roomId === null) return;
  if (remove) {
    await db.prepare("DELETE FROM open_rooms WHERE room_id = ?").bind(roomId).run();
    return;
  }

  const seats = room.seats.map((seat) => (seat?.kind === "cpu" ? { kind: "cpu" } : seat));
  const status = room.matchPlayers.length === 0 ? "waiting" : "playing";
  await db
    .prepare(`INSERT INTO open_rooms
      (room_id, game_id, name, settings, status, seats, host_id, open_seats, listed, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (room_id) DO UPDATE SET game_id = excluded.game_id, name = excluded.name,
        settings = excluded.settings, status = excluded.status, seats = excluded.seats,
        host_id = excluded.host_id, open_seats = excluded.open_seats, listed = excluded.listed,
        updated_at = excluded.updated_at`)
    .bind(
      roomId,
      gameId,
      name,
      JSON.stringify(settings),
      status,
      JSON.stringify(seats),
      hostId,
      seats.filter((seat) => seat === null).length,
      listed,
      now,
    )
    .run();
}
