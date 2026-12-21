import type { FeedbackStatus } from "#lib/admin/feedback.ts";
import type { FeedbackKind } from "#lib/feedback/kinds.ts";
import { cleanupFeedback, FEEDBACK_RETENTION_MS } from "../feedback/retention";

interface FeedbackSummary {
  id: string;
  kind: string;
  body: string;
  created_at: number;
}

interface FeedbackDetail extends FeedbackSummary {
  account_id: string;
  member: 0 | 1;
  page: string | null;
  viewport: string | null;
  user_agent: string | null;
}

export async function newFeedbackCount(db: D1Database, now: number): Promise<number> {
  return (
    (await db
      .prepare("SELECT COUNT(*) AS count FROM feedback WHERE status = 'new' AND created_at >= ?")
      .bind(now - FEEDBACK_RETENTION_MS)
      .first<number>("count")) ?? 0
  );
}

export async function listFeedback(
  db: D1Database,
  status: FeedbackStatus,
  kind: FeedbackKind | undefined,
  now: number,
) {
  const { results } = await db
    .prepare(`SELECT id, kind, substr(body, 1, 120) AS body, created_at FROM feedback
      WHERE status = ?1 AND created_at >= ?2 AND (?3 IS NULL OR kind = ?3)
      ORDER BY created_at DESC, id DESC LIMIT 50`)
    .bind(status, now - FEEDBACK_RETENTION_MS, kind ?? null)
    .all<FeedbackSummary>();
  return results;
}

export function feedbackDetail(db: D1Database, status: FeedbackStatus, id: string, now: number) {
  return db
    .prepare(`WITH selected AS (
      SELECT feedback.*, COALESCE(merges.target_account_id, feedback.account_id) AS sender_id
      FROM feedback
      LEFT JOIN account_merges AS merges ON merges.source_account_id = feedback.account_id
      WHERE feedback.id = ?1 AND feedback.status = ?2 AND feedback.created_at >= ?3
    )
    SELECT id, kind, body, created_at, sender_id AS account_id, page, viewport, user_agent,
      EXISTS (SELECT 1 FROM account_identities WHERE account_id = selected.sender_id) AS member
    FROM selected`)
    .bind(id, status, now - FEEDBACK_RETENTION_MS)
    .first<FeedbackDetail>();
}

export async function checkFeedback(db: D1Database, id: string, adminId: string, now: number) {
  const cutoff = now - FEEDBACK_RETENTION_MS;
  const [, updated, existing] = await db.batch([
    cleanupFeedback(db, now),
    db
      .prepare(`UPDATE feedback SET status = 'checked', checked_by = ?1, checked_at = ?2
      WHERE id = ?3 AND status = 'new' AND created_at >= ?4`)
      .bind(adminId, now, id, cutoff),
    db.prepare("SELECT 1 FROM feedback WHERE id = ? AND created_at >= ?").bind(id, cutoff),
  ]);
  if (updated!.meta.changes > 0) return "checked";
  return existing!.results.length > 0 ? "already_checked" : "not_found";
}
