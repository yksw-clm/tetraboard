const DAY_MS = 86_400_000;
export const REPORT_RETENTION_MS = 180 * DAY_MS;
export const ACTION_RETENTION_MS = 365 * DAY_MS;

export function cleanupReports(
  db: D1Database,
  now: number,
  incoming?: { reporterId: string; dedupKey: string },
): D1PreparedStatement[] {
  const cutoff = now - REPORT_RETENTION_MS;
  // 同じ通報を受け直せるよう、期限を過ぎた重複の行があれば先に消す。
  const reports = incoming
    ? db
        .prepare(`WITH duplicate AS (
        SELECT id FROM reports WHERE created_at < ?1 AND reporter_id = ?2 AND dedup_key = ?3
      ), expired AS (
        SELECT id FROM reports WHERE created_at < ?1 AND id NOT IN (SELECT id FROM duplicate)
        LIMIT (100 - (SELECT COUNT(*) FROM duplicate))
      )
      DELETE FROM reports WHERE id IN (SELECT id FROM duplicate UNION ALL SELECT id FROM expired)`)
        .bind(cutoff, incoming.reporterId, incoming.dedupKey)
    : db
        .prepare(`DELETE FROM reports WHERE id IN (
        SELECT id FROM reports WHERE created_at < ? LIMIT 100
      )`)
        .bind(cutoff);
  return [
    reports,
    db
      .prepare(`DELETE FROM moderation_actions WHERE id IN (
      SELECT id FROM moderation_actions WHERE created_at < ?1 AND NOT (
        action = 'suspend' AND EXISTS (
          SELECT 1 FROM account_suspensions s WHERE s.account_id = moderation_actions.target_id
            AND (s.ends_at IS NULL OR s.ends_at > ?2)
        )
      ) AND NOT (
        action = 'board_ban' AND EXISTS (
          SELECT 1 FROM board_posting_bans b WHERE b.account_id = moderation_actions.target_id
            AND (b.ends_at IS NULL OR b.ends_at > ?2)
        )
      ) LIMIT 100
    )`)
      // 止めている間は、その人の止める記録（理由の運営メモ）を消さない（ADR 0130 決定 3）。
      .bind(now - ACTION_RETENTION_MS, now),
    // 記録の行は 1 年残すが、対応前の名前と画像 ID を含む詳細（detail）は自由記述と同じ 180 日で消す。
    db
      .prepare(`UPDATE moderation_actions SET detail = NULL WHERE id IN (
      SELECT id FROM moderation_actions WHERE detail IS NOT NULL AND action NOT IN ('suspend', 'board_ban', 'delete_board_post', 'board_unban', 'set_board_switch') AND created_at < ? LIMIT 100
    )`)
      .bind(cutoff),
  ];
}
