import { removableGuest } from "@tetraboard/account-deletion";

// 条件を変えるときは packages/account-deletion と ADR 0157 をそろえる。

// 1 周にかかる日数をログから数えられるよう、先頭に戻るときに残す（ADR 0157 の「まだ決めていないこと」）。
function completed() {
  console.log("guest cleanup: pass completed");
}
export async function cleanupGuests(
  db: D1Database,
  now: number,
  { windowSize = 500 } = {},
): Promise<number | null> {
  const setting = await db
    .prepare("SELECT state, since, cursor FROM guest_cleanup WHERE id = 1")
    .first<{ state: string; since: number; cursor: string }>();
  if (setting?.state !== "on") return null;

  const { cursor, since } = setting;
  const window = await db
    .prepare(`
    SELECT max(id) AS last, count(*) AS n FROM (
      SELECT id FROM accounts WHERE id > ?1 ORDER BY id LIMIT ?2
    )
  `)
    .bind(cursor, windowSize)
    .first<{ last: string | null; n: number }>();
  if (!window) throw new Error("ゲストの片付けの範囲を取得できませんでした");

  // 別の回が先に進めたときや、途中で止めたときはどちらの文も何もしない。
  const enabled = "id = 1 AND state = 'on' AND cursor = ?1 AND since = ?2";
  const advance = db
    .prepare(`
    UPDATE guest_cleanup SET cursor = ?3, updated_at = ?4 WHERE ${enabled}
  `)
    .bind(cursor, since, window.n < windowSize ? "" : window.last, now);
  if (window.n === 0) {
    if ((await advance.run()).meta.changes > 0) completed();
    return 0;
  }

  const remove = db
    .prepare(`
    DELETE FROM accounts WHERE id > ?1 AND id <= ?3
      AND ${removableGuest("accounts", "?4", "?2")}
      AND EXISTS (SELECT 1 FROM guest_cleanup WHERE ${enabled})
    RETURNING 1
  `)
    .bind(cursor, since, window.last, now);
  const [deleted, advanced] = await db.batch([remove, advance]);
  if (!deleted) throw new Error("ゲストの削除結果を取得できませんでした");
  if (window.n < windowSize && advanced?.meta.changes) completed();
  // D1 の meta.changes は連鎖で消えた行も含むので、直接消した行だけを数える。
  return deleted.results.length;
}
