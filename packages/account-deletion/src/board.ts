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
