export interface PublishedAnnouncement {
  id: string;
  title: string;
  body: string;
  kind: string;
  date: string;
  lobby_until: number | null;
  first_published_at: number;
  created_at: number;
}

const columns = "id, title, body, kind, date, lobby_until, first_published_at, created_at";
const order = "date DESC, created_at DESC, id DESC";

export async function publishedAnnouncements(db: D1Database, limit: number, page: number) {
  const { results } = await db
    .prepare(
      `SELECT ${columns} FROM announcements WHERE published = 1 ORDER BY ${order} LIMIT ? OFFSET ?`,
    )
    .bind(limit + 1, (page - 1) * limit)
    .all<PublishedAnnouncement>();
  return { items: results.slice(0, limit), hasNext: results.length > limit };
}

export function publishedAnnouncement(db: D1Database, id: string) {
  return db
    .prepare(`SELECT ${columns} FROM announcements WHERE published = 1 AND id = ?`)
    .bind(id)
    .first<PublishedAnnouncement>();
}

/** ロビーの 1 件を読む文。部分索引で期限内の記事だけを読む（ADR 0174 の決定 4）。 */
export function lobbyAnnouncementStatement(db: D1Database, now: number) {
  // 統計のない SQLite は並びの索引を選び、公開中の記事を全部読むので、索引を指定する。
  return db
    .prepare(
      `SELECT ${columns} FROM announcements INDEXED BY announcements_lobby
      WHERE published = 1 AND lobby_until IS NOT NULL AND lobby_until > ?
      ORDER BY ${order} LIMIT 1`,
    )
    .bind(now);
}

export async function lobbyAnnouncement(db: D1Database, now: number) {
  return lobbyAnnouncementStatement(db, now).first<PublishedAnnouncement>();
}
