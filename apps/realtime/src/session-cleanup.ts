// 消すのは、画面の Worker の本人の確認（apps/web/src/lib/server/account/session.ts）で
// 使えない行（expires_at <= 今）だけ。境目を変えるときは、そちらと auth/login.ts、auth/merge.ts もそろえる（ADR 0063）。
// ゲスト（ログイン手段のないアカウント）の行は、期限から 30 日たってから消す。行が残るあいだは、
// ゲストの片付けがそのアカウントを消さないので、ルームの対局の保存を待てる（ADR 0157 決定 6）。
export const GUEST_SESSION_GRACE_MS = 30 * 24 * 60 * 60 * 1000;

export async function cleanupSessions(
  db: D1Database,
  now: number,
  { batchSize = 1000, maxBatches = 10 } = {},
): Promise<number> {
  const statement = db.prepare(`
    DELETE FROM sessions WHERE rowid IN (
      SELECT rowid FROM sessions WHERE expires_at <= ?1 AND (
        expires_at <= ?1 - ?3
        OR EXISTS (SELECT 1 FROM account_identities WHERE account_id = sessions.account_id)
      )
      ORDER BY expires_at LIMIT ?2
    )
  `);
  let deleted = 0;
  for (let batch = 0; batch < maxBatches; batch++) {
    const { meta } = await statement.bind(now, batchSize, GUEST_SESSION_GRACE_MS).run();
    deleted += meta.changes;
    if (meta.changes < batchSize) break;
  }
  return deleted;
}
