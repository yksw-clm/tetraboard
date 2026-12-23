const RETENTION_MS = 180 * 24 * 60 * 60 * 1000;

export async function cleanupPushSubscriptions(db: D1Database, now: number) {
  const { meta } = await db
    .prepare(`
    DELETE FROM push_subscriptions WHERE id IN (
      SELECT id FROM push_subscriptions WHERE seen_at < ? ORDER BY seen_at LIMIT 1000
    )
  `)
    .bind(now - RETENTION_MS)
    .run();
  return meta.changes;
}
