export function replyNotification(db: D1Database, postId: string) {
  return db
    .prepare(`
    INSERT INTO notifications (account_id, kind, created_at, topic_id, from_seq)
    SELECT t.author_account_id, 'reply', p.created_at, p.topic_id, p.seq
    FROM board_posts p JOIN board_topics t ON t.id = p.topic_id
    LEFT JOIN notification_state s ON s.account_id = t.author_account_id
    WHERE p.id = ?1 AND changes() = 1 AND p.seq > 1
      AND p.author_account_id <> t.author_account_id
      AND EXISTS (SELECT 1 FROM accounts WHERE id = t.author_account_id)
      AND COALESCE(s.replies, 1) = 1
    ON CONFLICT (account_id, topic_id) WHERE kind = 'reply' DO UPDATE SET
      from_seq = CASE WHEN notifications.created_at > COALESCE(
        (SELECT seen_at FROM notification_state WHERE account_id = excluded.account_id),
        (SELECT created_at FROM accounts WHERE id = excluded.account_id)
      ) THEN notifications.from_seq ELSE excluded.from_seq END,
      created_at = excluded.created_at
  `)
    .bind(postId);
}
