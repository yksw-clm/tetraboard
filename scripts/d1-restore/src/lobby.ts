import { lstatSync, readFileSync, writeFileSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import type { BatchD1 } from "../../legacy-migration/src/d1.ts";
import { violation } from "../../legacy-migration/src/errors.ts";
import { literal } from "./sql.ts";

type RoomVersion = { room_id: string; updated_at: number };
type Room = RoomVersion & {
  game_id: string;
  name: string;
  settings: string;
  status: string;
  seats: string;
  host_id: string;
  open_seats: number;
  listed: number;
};

const columns = [
  "room_id",
  "game_id",
  "name",
  "settings",
  "status",
  "seats",
  "host_id",
  "open_seats",
  "listed",
  "updated_at",
] as const;

type LobbyPlan = { insert: string[]; replace: string[]; remove: string[]; skipped: string[] };

function restoredRooms(file: string, apply: boolean, current: RoomVersion[]): Set<string> {
  if (!lstatSync(file, { throwIfNoEntry: false })) {
    if (apply) violation("--rooms-file", 1, "先に dry-run で戻した直後の部屋を保存する");
    const ids = current.map(({ room_id }) => room_id);
    writeFileSync(file, JSON.stringify(ids) + "\n", { flag: "wx", mode: 0o600 });
    return new Set(ids);
  }

  let ids: unknown;
  try {
    ids = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    violation("--rooms-file", 1, "戻した直後の部屋の一覧を読めること");
  }
  if (!Array.isArray(ids) || !ids.every((id): id is string => typeof id === "string"))
    violation("--rooms-file", 1, "部屋の ID の配列を指定する");
  return new Set(ids);
}

export function repairLobby(
  source: DatabaseSync,
  target: BatchD1,
  apply: boolean,
  exportedAt: number,
  roomsFile: string,
  show: (plan: LobbyPlan) => void,
): void {
  const rooms = source
    .prepare(`
    SELECT ${columns.join(", ")} FROM open_rooms ORDER BY room_id
  `)
    .all() as Room[];
  const exported = new Set(rooms.map(({ room_id }) => room_id));
  const current = target.query<RoomVersion>(
    "SELECT room_id, updated_at FROM open_rooms ORDER BY room_id",
    [],
  );
  const versions = new Map(current.map(({ room_id, updated_at }) => [room_id, updated_at]));
  const restored = restoredRooms(roomsFile, apply, current);
  const missing = rooms.filter(({ room_id }) => !versions.has(room_id));
  const insert = missing.filter(({ room_id }) => !restored.has(room_id));
  const skipped = missing.filter(({ room_id }) => restored.has(room_id));
  const replace = rooms.filter(
    (room) => room.updated_at > (versions.get(room.room_id) ?? Infinity),
  );
  const remove = current.filter(
    (room) => room.updated_at <= exportedAt && !exported.has(room.room_id),
  );
  show({
    insert: insert.map(({ room_id }) => room_id),
    replace: replace.map(({ room_id }) => room_id),
    remove: remove.map(({ room_id }) => room_id),
    skipped: skipped.map(({ room_id }) => room_id),
  });
  if (!apply) return;

  const readSeats = source.prepare("SELECT account_id FROM open_room_seats WHERE room_id = ?");
  for (const room of [...insert, ...replace]) {
    const id = literal(room.room_id);
    const version = versions.get(room.room_id);
    // 席を入れ替える前に、一覧を読んだときから部屋が変わっていないことを確かめる。
    const guard =
      version === undefined
        ? `NOT EXISTS (SELECT 1 FROM open_rooms WHERE room_id = ${id})`
        : `EXISTS (SELECT 1 FROM open_rooms WHERE room_id = ${id} AND updated_at = ${literal(version)})`;
    const seats = readSeats.all(room.room_id) as { account_id: string }[];
    target.batch([
      `DELETE FROM open_room_seats WHERE room_id = ${id} AND ${guard}`,
      ...seats.map(
        ({ account_id }) => `
        INSERT INTO open_room_seats (room_id, account_id)
        SELECT ${id}, ${literal(account_id)} WHERE ${guard}
      `,
      ),
      `INSERT INTO open_rooms (${columns.join(", ")})
        SELECT ${columns.map((column) => literal(room[column])).join(", ")} WHERE ${guard}
        ON CONFLICT (room_id) DO UPDATE SET ${columns
          .slice(1)
          .map((column) => `${column} = excluded.${column}`)
          .join(", ")}`,
    ]);
  }
  for (const room of remove) {
    const condition = `room_id = ${literal(room.room_id)} AND updated_at = ${literal(room.updated_at)}`;
    target.batch([
      `DELETE FROM open_room_seats WHERE room_id IN (SELECT room_id FROM open_rooms WHERE ${condition})`,
      `DELETE FROM open_rooms WHERE ${condition}`,
    ]);
  }
}
