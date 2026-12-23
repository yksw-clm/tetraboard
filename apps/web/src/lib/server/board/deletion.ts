import { refreshBoardTopics, refreshReplyNotifications } from "@tetraboard/account-deletion";

export function markBoardPostDeleted(
  db: D1Database,
  deletedBy: "author" | "admin",
  condition: string,
) {
  return db.prepare(`UPDATE board_posts SET body = '', deleted_at = ?3, deleted_by = '${deletedBy}'
    WHERE ${condition} AND deleted_at IS NULL`);
}

export async function deletePost(db: D1Database, accountId: string, id: string, now: number) {
  const owned = "id = ?1 AND author_account_id = ?2";
  const deleted = `${owned} AND deleted_by = 'author'`;
  const results = await db.batch([
    markBoardPostDeleted(db, "author", owned).bind(id, accountId, now),
    db.prepare(refreshBoardTopics(deleted)).bind(id, accountId),
    ...refreshReplyNotifications(deleted).map((sql) => db.prepare(sql).bind(id, accountId)),
    db
      .prepare(`SELECT 1 FROM board_posts WHERE ${owned} AND deleted_by = 'author'`)
      .bind(id, accountId),
  ]);
  return Boolean(results.at(-1)?.results.length);
}
