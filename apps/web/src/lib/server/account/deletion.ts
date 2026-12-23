import { resolvePlayingSeats } from "@tetraboard/playing-seats";
import { imageKinds } from "#lib/images/kinds.ts";
import { waitUntil } from "cloudflare:workers";
import { logError } from "@tetraboard/error-log";
import { deleteAccountImages, retireOrphanImages, sweepImages } from "#lib/server/images/sweep.ts";
import type { GameRoomRpc } from "@tetraboard/realtime-api";
import { resolveRatedEntries, type RoomEntryStatus } from "@tetraboard/rating-store";
import { accountIds, deletionSql, hasSeat, hasSession } from "@tetraboard/account-deletion";

type Rooms = { getByName(name: string): Pick<GameRoomRpc, "ratedEntryStatus" | "isPlaying"> };

/**
 * ルームに本人の席の状態を聞く（ADR 0043 決定 9 の askRoom）。席がなければ印を片付けてよい。
 * 退室したか終局したが保存がまだなら finished として印を残し、退会を断る（ADR 0080 決定 5）。
 */
function askRoom(rooms: Rooms) {
  return (roomId: string, accountId: string): Promise<RoomEntryStatus> =>
    rooms.getByName(roomId).ratedEntryStatus({ accountId });
}

/** 退会を確かめる前に、本人と統合元の古い印を片付ける。 */
async function settleSeatEntries(db: D1Database, rooms: Rooms, id: string, now: number) {
  const { results } = await db
    .prepare(`
    SELECT ids.account_id, EXISTS (
      SELECT 1 FROM rated_entries WHERE account_id = ids.account_id
    ) AS rated
    FROM (${accountIds}) AS ids
  `)
    .bind(id)
    .all<{ account_id: string; rated: number }>();
  await resolvePlayingSeats(
    db,
    results.map((row) => row.account_id),
    {
      now,
      askRoom: (roomId, playerId) => rooms.getByName(roomId).isPlaying({ playerId }),
    },
  );
  for (const { account_id: accountId, rated } of results) {
    if (rated) await resolveRatedEntries(db, accountId, { now, askRoom: askRoom(rooms) });
  }
}

/** 退会の batch。Stripe を止めたあとなので、一時の失敗ではやり直して最後まで進める。 */
async function runDeletion(db: D1Database, id: string, tokenHash: string, now: number) {
  const statements = () => [
    db.prepare(accountIds).bind(id),
    ...deletionSql().map((sql) => db.prepare(sql).bind(id, now, tokenHash)),
  ];
  for (let attempt = 0; ; attempt++) {
    try {
      const [accounts, started] = await db.batch<{ account_id: string }>(statements());
      if (started?.meta.changes) return accounts?.results ?? [];
      return null;
    } catch (error) {
      // 書けたのに応答だけが失われたときは、同じ時刻の印で見分ける。
      const done = await db
        .prepare("SELECT 1 FROM deleted_accounts WHERE account_id = ? AND deleted_at = ?")
        .bind(id, now)
        .first()
        .catch(() => null);
      if (done) return [];
      if (attempt >= 2) throw error;
      await new Promise<void>((resolve) => setTimeout(resolve, 100 * (attempt + 1)));
    }
  }
}

export async function deleteAccount(
  db: D1Database,
  rooms: Rooms,
  id: string,
  tokenHash: string,
  now: number,
  bucket: R2Bucket,
  // 退会の前に Premium の契約を止める（ADR 0124 の決定 6）。止められなければ false。
  stopPremium: () => Promise<boolean>,
) {
  await settleSeatEntries(db, rooms, id, now);
  // 契約を止めたのに退会を断ることがないよう、Stripe を呼ぶ前に断る理由を確かめる。
  const before = await db
    .prepare(`
    SELECT ${hasSession} AND NOT EXISTS (SELECT 1 FROM deleted_accounts WHERE account_id = ?1)
      AS allowed, (${hasSeat}) AS in_room
  `)
    .bind(id, now, tokenHash)
    .first<{ allowed: number; in_room: number }>();
  if (!before?.allowed) return "unauthorized";
  if (before.in_room) return "in_room";
  if (!(await stopPremium())) return "premium_failed";

  const accounts = await runDeletion(db, id, tokenHash, now);
  if (accounts) {
    const clean = async () => {
      await deleteAccountImages(
        db,
        bucket,
        accounts.map(({ account_id }) => account_id),
        now,
      ).catch(() => logError("background_failed", { entry: "account_image_deletion" }));
      await retireOrphanImages(db, now).catch(() =>
        logError("background_failed", { entry: "orphan_image_retirement" }),
      );
      await Promise.all(
        imageKinds.map((kind) =>
          sweepImages(kind, db, bucket, now).catch(() =>
            logError("background_failed", { entry: `${kind.name}_sweep` }),
          ),
        ),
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
