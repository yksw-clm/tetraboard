export async function cleanupSessions(
  db: D1Database,
  now: number,
  { batchSize = 1000, maxBatches = 10 } = {},
): Promise<number> {
  const statement = db.prepare(
    "DELETE FROM sessions WHERE rowid IN (SELECT rowid FROM sessions WHERE expires_at <= ?1 ORDER BY expires_at LIMIT ?2)",
  );
  let deleted = 0;
  for (let batch = 0; batch < maxBatches; batch++) {
    const { meta } = await statement.bind(now, batchSize).run();
    deleted += meta.changes;
    if (meta.changes < batchSize) break;
  }
  return deleted;
}
