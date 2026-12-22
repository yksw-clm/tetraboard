import { waitUntil } from "cloudflare:workers";
import { logError } from "@tetraboard/error-log";
import { deleteRetiredAccountImages, sweepAvatarImages } from "#lib/server/images/sweep.ts";
import type { GameRoomRpc } from "@tetraboard/realtime-api";
import { resolveRatedEntries, type RoomEntryStatus } from "@tetraboard/rating-store";
import { accountIds, deletionSql, hasSeat, hasSession } from "@tetraboard/account-deletion";

type Rooms = { getByName(name: string): Pick<GameRoomRpc, "snapshot"> };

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
  bucket: R2Bucket,
) {
  await settleRatedEntries(db, rooms, id, now);
  const [accounts, started] = await db.batch<{ account_id: string }>([
    db.prepare(accountIds).bind(id),
    ...deletionSql().map((sql) => db.prepare(sql).bind(id, now, tokenHash)),
  ]);
  if (started?.meta.changes && accounts) {
    const clean = async () => {
      await deleteRetiredAccountImages(
        db,
        bucket,
        accounts.results.map(({ account_id }) => account_id),
      ).catch(() => logError("background_failed", { entry: "avatar_account_deletion" }));
      await sweepAvatarImages(db, bucket, now).catch(() =>
        logError("background_failed", { entry: "avatar_sweep" }),
      );
    };
    waitUntil(clean());
    return "deleted";
  }

  const blocked = await db
    .prepare(`
    SELECT ${hasSession} AND (${hasSeat})
      AND NOT EXISTS (SELECT 1 FROM deleted_accounts WHERE account_id = ?1) AS in_room
  `)
    .bind(id, Date.now(), tokenHash)
    .first<number>("in_room");
  return blocked ? "in_room" : "unauthorized";
}
