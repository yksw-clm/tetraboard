import type { BatchD1 } from "../../legacy-migration/src/d1.ts";
import { literal } from "./sql.ts";

type RoomVersion = { room_id: string; updated_at: number | null };
type LobbyPlan = { remove: string[]; keep: string[] };

export function repairLobby(
  target: BatchD1,
  apply: boolean,
  exportedAt: number,
  show: (plan: LobbyPlan) => void,
): void {
  const current = target.query<RoomVersion>(
    `SELECT room_id, updated_at FROM open_rooms
     UNION ALL
     SELECT DISTINCT room_id, NULL AS updated_at FROM open_room_seats AS seats
     WHERE NOT EXISTS (SELECT 1 FROM open_rooms WHERE room_id = seats.room_id)
     ORDER BY room_id`,
    [],
  );
  const plan: LobbyPlan = { remove: [], keep: [] };
  for (const { room_id, updated_at } of current) {
    if (updated_at === null || updated_at < exportedAt) plan.remove.push(room_id);
    else plan.keep.push(room_id);
  }
  show(plan);
  if (!apply) return;

  const cutoff = literal(exportedAt);
  for (const roomId of plan.remove) {
    const id = literal(roomId);
    target.batch([
      `DELETE FROM open_rooms WHERE room_id = ${id} AND updated_at < ${cutoff}`,
      `DELETE FROM open_room_seats WHERE room_id = ${id}
       AND NOT EXISTS (SELECT 1 FROM open_rooms WHERE room_id = ${id})`,
    ]);
  }
}
