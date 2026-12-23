import { refreshBoardTopics, refreshReplyNotifications } from "@tetraboard/account-deletion";
import { markBoardPostDeleted } from "../board/deletion";
import { cleanupReports, REPORT_RETENTION_MS } from "../report/retention";

export async function deleteBoardPost(
  db: D1Database,
  { id, adminId, memo, now }: { id: string; adminId: string; memo: string | null; now: number },
) {
  const actionId = crypto.randomUUID();
  const scope = "target_kind = 'board_post' AND target_id = ?1 AND status = 'open'";
  const logged = "id = ?1 AND EXISTS (SELECT 1 FROM moderation_actions WHERE id = ?2)";
  const cleanup = cleanupReports(db, now);
  const results = await db.batch([
    ...cleanup,
    db
      .prepare(`
      INSERT INTO moderation_actions
        (id, admin_id, action, target_kind, target_id, report_count, memo, detail, created_at)
      SELECT ?2, ?3, 'delete_board_post', 'board_post', p.id,
        (SELECT COUNT(*) FROM reports WHERE ${scope} AND created_at >= ?4), ?5,
        json_object('topicId', p.topic_id, 'seq', p.seq), ?6
      FROM board_posts p WHERE p.id = ?1 AND p.deleted_at IS NULL
    `)
      .bind(id, actionId, adminId, now - REPORT_RETENTION_MS, memo, now),
    markBoardPostDeleted(db, "admin", logged).bind(id, actionId, now),
    db.prepare(refreshBoardTopics(logged)).bind(id, actionId),
    ...refreshReplyNotifications(logged).map((sql) => db.prepare(sql).bind(id, actionId)),
    db
      .prepare(`
      UPDATE reports SET status = 'resolved', action_id = ?3, handled_at = ?4
      WHERE ${scope} AND created_at >= ?2 AND EXISTS (SELECT 1 FROM moderation_actions WHERE id = ?3)
    `)
      .bind(id, now - REPORT_RETENTION_MS, actionId, now),
  ]);
  return results[cleanup.length]?.meta.changes === 1;
}
