import type { IndexedSeat } from "@tetraboard/realtime-api";
import type { DecideContext } from "@tetraboard/game-core";
import {
  releaseInactivePlayingSeatsStatement,
  releasePlayingSeatsStatement,
} from "@tetraboard/playing-seats";
import { activePlayingAccount } from "./playing-seats.ts";
import type { LoadedRoom } from "./room.ts";

export async function writeOpenRoom(
  db: D1Database,
  room: LoadedRoom,
  listed: number,
  remove: boolean,
  now: number,
  matchId: string | null | undefined,
  ctx: DecideContext,
): Promise<void> {
  const { roomId, gameId, name, settings, hostId } = room.values;
  if (roomId === null) return;
  const clearSeats = db.prepare("DELETE FROM open_room_seats WHERE room_id = ?").bind(roomId);
  if (remove) {
    await db.batch([
      clearSeats,
      db.prepare("DELETE FROM open_rooms WHERE room_id = ?").bind(roomId),
      ...(matchId === null ? [releasePlayingSeatsStatement(db, { roomId })] : []),
    ]);
    return;
  }

  // 退室した人の席は残るが、印（left）を付け、本人のルームの表には入れない（ADR 0039 決定 1）。
  const seats = room.seats.map((seat, index): IndexedSeat =>
    seat?.kind === "cpu"
      ? { kind: "cpu" }
      : seat !== null && room.leftSeats.has(index)
        ? { ...seat, left: true }
        : seat,
  );
  const status = room.matchPlayers.length === 0 ? "waiting" : "playing";
  const upsertRoom = db
    .prepare(`INSERT INTO open_rooms
      (room_id, game_id, name, settings, status, seats, host_id, open_seats, listed, updated_at, rated, tournament_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (room_id) DO UPDATE SET game_id = excluded.game_id, name = excluded.name,
        settings = excluded.settings, status = excluded.status, seats = excluded.seats,
        host_id = excluded.host_id, open_seats = excluded.open_seats, listed = excluded.listed,
        updated_at = excluded.updated_at, rated = excluded.rated, tournament_id = excluded.tournament_id`)
    .bind(
      roomId,
      gameId,
      name,
      JSON.stringify(settings),
      status,
      JSON.stringify(seats),
      hostId ?? "",
      seats.filter((seat) => seat === null).length,
      listed,
      now,
      Number(room.rated !== null),
      room.tournament?.tournamentId ?? null,
    );
  const insertSeat = db.prepare("INSERT INTO open_room_seats (room_id, account_id) VALUES (?, ?)");
  const humanSeats = room.seats.flatMap((seat, index) =>
    seat?.kind === "human" && !room.leftSeats.has(index)
      ? [insertSeat.bind(roomId, seat.playerId)]
      : [],
  );
  const statements = [upsertRoom, clearSeats, ...humanSeats];
  if (matchId != null && room.matchPlayers.length) {
    const activeAccountIds = room.matchPlayers.flatMap((_, index) => {
      const id = activePlayingAccount(room, index, ctx);
      return id === null ? [] : [id];
    });
    statements.push(
      releaseInactivePlayingSeatsStatement(db, { roomId, matchId, activeAccountIds }),
    );
  }
  await db.batch(statements);
}
