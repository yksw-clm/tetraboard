const accountIds = `
  SELECT ?1 UNION ALL
  SELECT source_account_id FROM account_merges WHERE target_account_id = ?1
`;

const hasSeat = `
  EXISTS (SELECT 1 FROM open_room_seats WHERE account_id IN (${accountIds}))
  OR EXISTS (SELECT 1 FROM rated_entries WHERE account_id IN (${accountIds}))
`;

const hasSession = `
  EXISTS (SELECT 1 FROM sessions WHERE account_id = ?1 AND expires_at > ?2 AND token_hash = ?3)
`;

export async function deleteAccount(db: D1Database, id: string, tokenHash: string, now: number) {
  // セッションも照合し、同じミリ秒に再送されても前の batch の印を使わない。
  const deleting = `
    EXISTS (SELECT 1 FROM deleted_accounts WHERE account_id = ?1 AND deleted_at = ?2)
    AND ${hasSession}
  `;
  const prepare = (sql: string) => db.prepare(sql).bind(id, now, tokenHash);
  const [started] = await db.batch([
    prepare(`
      INSERT INTO deleted_accounts (account_id, deleted_at)
      SELECT ?1, ?2 WHERE ${hasSession}
        AND NOT (${hasSeat})
        AND NOT EXISTS (SELECT 1 FROM deleted_accounts WHERE account_id = ?1)
    `),
    prepare(`
      INSERT INTO deleted_accounts (account_id, deleted_at)
      SELECT source_account_id, ?2 FROM account_merges
      WHERE target_account_id = ?1 AND ${deleting}
    `),
    prepare(`DELETE FROM feedback WHERE account_id IN (${accountIds}) AND ${deleting}`),
    prepare(`UPDATE reports SET note = NULL WHERE reporter_id IN (${accountIds}) AND ${deleting}`),
    prepare(`
      DELETE FROM accounts WHERE id IN (
        SELECT source_account_id FROM account_merges WHERE target_account_id = ?1
      ) AND ${deleting}
    `),
    prepare(`DELETE FROM account_merges WHERE target_account_id = ?1 AND ${deleting}`),
    prepare(`DELETE FROM accounts WHERE id = ?1 AND ${deleting}`),
  ]);
  if (started?.meta.changes) return "deleted";

  const blocked = await db
    .prepare(`
    SELECT ${hasSession} AND (${hasSeat})
      AND NOT EXISTS (SELECT 1 FROM deleted_accounts WHERE account_id = ?1) AS in_room
  `)
    .bind(id, Date.now(), tokenHash)
    .first<number>("in_room");
  return blocked ? "in_room" : "unauthorized";
}
