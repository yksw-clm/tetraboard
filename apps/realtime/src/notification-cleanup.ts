const RETENTION_MS = 90 * 24 * 60 * 60 * 1000;

export async function cleanupNotifications(db: D1Database, now: number) {
  const { meta } = await db
    .prepare(`
    DELETE FROM notifications WHERE id IN (
      SELECT id FROM notifications WHERE created_at < ? ORDER BY created_at LIMIT 1000
    )
  `)
    .bind(now - RETENTION_MS)
    .run();
  return meta.changes;
}
