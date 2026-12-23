import { activeHumanSeatSql, type IndexedSeat, type PlayerId } from "@tetraboard/realtime-api";
import type { OpenRoom } from "#lib/lobby/open-rooms.ts";
import { profileRows, readPlayers } from "#lib/server/profile/players.ts";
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

function openRoomsSql(lobby: boolean): string {
  const gameFilter = lobby ? "game_id IN (SELECT value FROM json_each(?2))" : "game_id = ?2";
  // + を付けた条件は索引の選択に使わせず、ロビーでは (listed, status, updated_at) の順で読む。
  const armGame = lobby ? "+game_id IN (SELECT value FROM json_each(?2))" : "game_id = ?2";
  const hasHuman = activeHumanSeatSql("open_rooms.seats");
  const arm = (
    rank: number,
    where: string,
  ) => `SELECT * FROM (SELECT open_rooms.*, ${rank} AS rank FROM open_rooms
    WHERE listed = 1 AND ${armGame} AND ${where} AND room_id NOT IN (SELECT room_id FROM own_rooms)
    ORDER BY updated_at DESC, room_id LIMIT ?3)`;
  // 1 は募集中、2 は待機中の満席（ゲームのページだけ）、3 は退室していない人間がいる対局。
  return `WITH own_rooms AS (SELECT room_id FROM open_room_seats WHERE account_id = ?1)
  SELECT room_id, game_id, name, status, open_seats, seats, host_id, settings, rank = 0 AS mine, rated FROM (
    SELECT open_rooms.*, 0 AS rank FROM own_rooms JOIN open_rooms USING (room_id) WHERE ${gameFilter}
    UNION ALL ${arm(1, "status = 'waiting' AND +open_seats > 0")}
    ${lobby ? "" : `UNION ALL ${arm(2, "status = 'waiting' AND +open_seats = 0")}`}
    UNION ALL ${arm(3, `status = 'playing' AND ${hasHuman}`)}
  ) ORDER BY rank, updated_at DESC, room_id LIMIT ?3`;
}

function bindOpenRooms(
  statement: D1PreparedStatement,
  accountId: PlayerId | null,
  game: string | readonly string[],
): D1PreparedStatement {
  const lobby = typeof game !== "string";
  return statement.bind(accountId, lobby ? JSON.stringify(game) : game, lobby ? 4 : 50);
}

export function openRoomsStatement(
  db: D1Database,
  accountId: PlayerId | null,
  game: string | readonly string[],
): D1PreparedStatement {
  return bindOpenRooms(db.prepare(openRoomsSql(typeof game !== "string")), accountId, game);
}

export function openRoomPlayersStatement(
  db: D1Database,
  accountId: PlayerId | null,
  game: string | readonly string[],
): D1PreparedStatement {
  const query = profileRows(
    db,
    `SELECT DISTINCT json_extract(seat.value, '$.playerId') AS source_id
    FROM (${openRoomsSql(typeof game !== "string")}) AS listed_rooms, json_each(listed_rooms.seats) AS seat
    WHERE json_extract(seat.value, '$.kind') = 'human'`,
  );
  return bindOpenRooms(query, accountId, game);
}

export function readOpenRoomRows(
  roomRows: readonly unknown[],
  playerRows: readonly unknown[],
): OpenRoom[] {
  const rooms = (roomRows as readonly Row[]).map((row) => ({
    ...row,
    seats: JSON.parse(row.seats) as IndexedSeat[],
  }));
  const players = readPlayers(playerRows);
  return rooms.flatMap((row) => {
    const settings = parseSavedSettings(row.game_id, JSON.parse(row.settings));
    if (settings === null) return [];
    const seats = row.seats.map((seat) => {
      const profile = seat?.kind === "human" ? players.get(seat.playerId) : undefined;
      return {
        kind: seat?.kind ?? ("empty" as const),
        ...(seat?.kind === "human" ? { avatar: profile?.avatar } : {}),
        ...(profile?.premium ? { premium: true as const } : {}),
        host: row.rated === 0 && seat?.kind === "human" && seat.playerId === row.host_id,
      };
    });
    return [
      {
        roomId: row.room_id,
        gameId: row.game_id,
        name: row.name,
        status: row.status,
        openSeats: row.open_seats,
        mine: row.mine === 1,
        ...(row.rated === 1 ? { rated: true as const } : {}),
        seats,
        ...("mode" in settings ? { mode: settings.mode } : {}),
        ...("threePlayerAttackProhibited" in settings
          ? { threePlayerAttackProhibited: settings.threePlayerAttackProhibited }
          : {}),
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
  const [rooms, players] = await db.batch([
    openRoomsStatement(db, accountId, game),
    openRoomPlayersStatement(db, accountId, game),
  ]);
  return readOpenRoomRows(rooms!.results, players!.results);
}
