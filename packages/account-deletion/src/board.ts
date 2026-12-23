export function refreshBoardTopics(posts: string) {
  return `
    UPDATE board_topics AS t
    SET live_posts = (SELECT COUNT(*) FROM board_posts WHERE topic_id = t.id AND deleted_at IS NULL),
      sort_at = MAX(t.listed_at, COALESCE(
        (SELECT MAX(created_at) FROM board_posts WHERE topic_id = t.id AND deleted_at IS NULL),
        t.listed_at
      )),
      (title, deleted_at) = (
        SELECT
          CASE WHEN first.deleted_at IS NULL THEN t.title END,
          first.deleted_at
        FROM (SELECT 1) LEFT JOIN board_posts first
          ON first.topic_id = t.id AND first.seq = 1 AND t.kind <> 'tournament'
      )
    WHERE t.id IN (SELECT topic_id FROM board_posts WHERE ${posts})
  `;
}

export function refreshReplyNotifications(posts: string) {
  const affected = `kind = 'reply' AND topic_id IN (SELECT topic_id FROM board_posts WHERE ${posts})`;
  const live = `FROM board_posts p WHERE p.topic_id = n.topic_id AND p.seq >= n.from_seq
    AND p.author_account_id <> n.account_id AND p.deleted_at IS NULL`;
  return [
    `DELETE FROM notifications AS n WHERE ${affected}
      AND (EXISTS (SELECT 1 FROM board_topics WHERE id = n.topic_id AND deleted_at IS NOT NULL)
        OR NOT EXISTS (SELECT 1 ${live}))`,
    `UPDATE notifications AS n SET created_at = (SELECT MAX(p.created_at) ${live}) WHERE ${affected}`,
  ];
}
