export const FEEDBACK_RETENTION_MS = 180 * 86_400_000;

export function cleanupFeedback(db: D1Database, now: number): D1PreparedStatement {
  return db
    .prepare(`DELETE FROM feedback WHERE id IN (
      SELECT id FROM feedback WHERE created_at < ? LIMIT 100
    )`)
    .bind(now - FEEDBACK_RETENTION_MS);
}
