import type { GameRoomRpc } from "@tetraboard/realtime-api";
import { resolveRatedEntries, type RoomEntryStatus } from "@tetraboard/rating-store";

type Rooms = { getByName(name: string): Pick<GameRoomRpc, "snapshot"> };

const accountIds = `
  SELECT ?1 UNION ALL
  SELECT source_account_id FROM account_merges WHERE target_account_id = ?1
`;

const hasSeat = `
  EXISTS (SELECT 1 FROM open_room_seats WHERE account_id IN (${accountIds}))
  OR EXISTS (SELECT 1 FROM rated_entries WHERE account_id IN (${accountIds}))
`;

const hasSession = `
  EXISTS (SELECT 1 FROM sessions WHERE account_id = ?1 AND expires_at > ?2 AND token_hash = ?3)
`;

/**
 * ルームに本人の席の状態を聞く（ADR 0043 決定 9 の askRoom）。席がなければ印を片付けてよい。
 * 退室したか終局したが保存がまだなら finished として印を残し、退会を断る（ADR 0080 決定 5）。
 */
function askRoom(rooms: Rooms) {
  return async (roomId: string, accountId: string): Promise<RoomEntryStatus> => {
    const result = await rooms.getByName(roomId).snapshot({ playerId: accountId });
    if (!result.ok) {
      if (result.error.code === "room_not_found") return "room_not_found";
      throw new Error(`ルームの状態を読めませんでした: ${result.error.code}`);
    }
    const { seats, yourSeat, status } = result.value;
    const seated = seats.some((seat) => seat?.kind === "human" && seat.playerId === accountId);
    if (!seated) return "none";
    return yourSeat !== null && status !== "finished" ? "playing" : "finished";
  };
}

/** 退会の batch の前に、ルームが消えたあとも残ったレート戦の印を片付ける（ADR 0043 決定 9）。 */
async function settleRatedEntries(db: D1Database, rooms: Rooms, id: string, now: number) {
  const { results } = await db
    .prepare(`SELECT DISTINCT account_id FROM rated_entries WHERE account_id IN (${accountIds})`)
    .bind(id)
    .all<{ account_id: string }>();
  for (const { account_id: accountId } of results) {
    await resolveRatedEntries(db, accountId, { now, askRoom: askRoom(rooms) });
  }
}

export async function deleteAccount(
  db: D1Database,
  rooms: Rooms,
  id: string,
  tokenHash: string,
  now: number,
) {
  await settleRatedEntries(db, rooms, id, now);
  // セッションも照合し、同じミリ秒に再送されても前の batch の印を使わない。
  const deleting = `
    EXISTS (SELECT 1 FROM deleted_accounts WHERE account_id = ?1 AND deleted_at = ?2)
    AND ${hasSession}
  `;
  const prepare = (sql: string) => db.prepare(sql).bind(id, now, tokenHash);
  // handle_history は退会後も @ID の予約を残す（ADR 0081）。
  const [started] = await db.batch([
    prepare(`
      INSERT INTO deleted_accounts (account_id, deleted_at)
      SELECT ?1, ?2 WHERE ${hasSession}
        AND NOT (${hasSeat})
        AND NOT EXISTS (SELECT 1 FROM deleted_accounts WHERE account_id = ?1)
    `),
    prepare(`
      INSERT INTO deleted_accounts (account_id, deleted_at)
      SELECT source_account_id, ?2 FROM account_merges
      WHERE target_account_id = ?1 AND ${deleting}
    `),
    prepare(`DELETE FROM feedback WHERE account_id IN (${accountIds}) AND ${deleting}`),
    prepare(`UPDATE reports SET note = NULL WHERE reporter_id IN (${accountIds}) AND ${deleting}`),
    prepare(`
      DELETE FROM accounts WHERE id IN (
        SELECT source_account_id FROM account_merges WHERE target_account_id = ?1
      ) AND ${deleting}
    `),
    prepare(`DELETE FROM account_merges WHERE target_account_id = ?1 AND ${deleting}`),
    prepare(`DELETE FROM accounts WHERE id = ?1 AND ${deleting}`),
  ]);
  if (started?.meta.changes) return "deleted";

  const blocked = await db
    .prepare(`
    SELECT ${hasSession} AND (${hasSeat})
      AND NOT EXISTS (SELECT 1 FROM deleted_accounts WHERE account_id = ?1) AS in_room
  `)
    .bind(id, Date.now(), tokenHash)
    .first<number>("in_room");
  return blocked ? "in_room" : "unauthorized";
}
