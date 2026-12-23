import type { Cookies } from "@sveltejs/kit";
import type { NotificationItem, NotificationList } from "#lib/notifications/types.ts";
import { deletedPlayerName } from "#lib/profile/rules.ts";
import { loadPlayers } from "../profile/players.ts";
import { notificationLifetime, readNoticeSeen } from "./header.ts";
import { notificationContext } from "./settings.ts";

type TournamentRow = {
  kind: "tournament";
  id: number;
  created_at: number;
  number: number;
  game_id: string;
  rank: number;
  tied: number;
  units: number;
  games: number;
  entrants: number;
};
type ReplyRow = {
  kind: "reply";
  id: number;
  created_at: number;
  topic_id: number;
  title: string;
  first_seq: number;
  author_id: string;
  authors: number;
  count: number;
};

async function personalItems(
  db: D1Database,
  accountId: string,
  cutoff: number,
  seen: number,
  member: boolean,
) {
  const replies = `FROM board_posts p WHERE p.topic_id = n.topic_id AND p.seq >= n.from_seq
    AND p.deleted_at IS NULL AND p.author_account_id <> n.account_id`;
  const { results } = await db
    .prepare(`
    SELECT n.id, n.kind, n.created_at, t.number, t.game_id, n.rank, n.tied, n.units, n.games,
      n.entrants, n.topic_id, topic.title,
      (SELECT MIN(p.seq) ${replies}) AS first_seq,
      (SELECT p.author_account_id ${replies} ORDER BY p.seq DESC LIMIT 1) AS author_id,
      (SELECT COUNT(DISTINCT p.author_account_id) ${replies}) AS authors,
      (SELECT COUNT(*) ${replies}) AS count
    FROM notifications n
    LEFT JOIN tournaments t ON t.id = n.tournament_id
    LEFT JOIN board_topics topic ON topic.id = n.topic_id
    WHERE n.account_id = ?1 AND n.created_at >= ?2
      AND (t.id IS NOT NULL OR (?3 = 1 AND n.kind = 'reply' AND topic.deleted_at IS NULL
        AND topic.title IS NOT NULL AND EXISTS (SELECT 1 ${replies})))
    ORDER BY n.created_at DESC, n.id DESC LIMIT 20
  `)
    .bind(accountId, cutoff, Number(member))
    .all<TournamentRow | ReplyRow>();
  const players = await loadPlayers(
    db,
    results.flatMap((row) => (row.kind === "reply" ? [row.author_id] : [])),
  );
  return results.map((row): NotificationItem => {
    const base = {
      id: `personal-${row.id}`,
      createdAt: row.created_at,
      unread: row.created_at > seen,
    };
    if (row.kind === "tournament") {
      return {
        ...base,
        kind: row.kind,
        number: row.number,
        gameId: row.game_id,
        rank: row.rank,
        tied: Boolean(row.tied),
        units: row.units,
        games: row.games,
        entrants: row.entrants,
      };
    }
    return {
      ...base,
      kind: row.kind,
      topicId: row.topic_id,
      firstSeq: row.first_seq,
      title: row.title,
      author: players.get(row.author_id)?.name ?? deletedPlayerName,
      authors: row.authors,
      count: row.count,
    };
  });
}

async function announcements(db: D1Database, cutoff: number, seen: number) {
  const { results } = await db
    .prepare(`
    SELECT id, title, first_published_at FROM announcements
    WHERE published = 1 AND first_published_at >= ? ORDER BY first_published_at DESC LIMIT 20
  `)
    .bind(cutoff)
    .all<{ id: string; title: string; first_published_at: number }>();
  return results.map((row): NotificationItem => ({
    id: `announcement-${row.id}`,
    kind: "announcement",
    announcementId: row.id,
    title: row.title,
    createdAt: row.first_published_at,
    unread: row.first_published_at > seen,
  }));
}

export async function listNotifications(
  db: D1Database,
  accountId: string | null,
  cookies: Pick<Cookies, "get">,
  now = Date.now(),
): Promise<NotificationList> {
  const context = accountId === null ? null : await notificationContext(db, accountId);
  const seen = context?.seen_at ?? (accountId === null ? (readNoticeSeen(cookies) ?? now) : now);
  const cutoff = now - notificationLifetime;
  const [articles, personal] = await Promise.all([
    context?.announcements === 0 ? [] : announcements(db, cutoff, seen),
    context && accountId !== null
      ? personalItems(db, accountId, cutoff, seen, Boolean(context.member))
      : [],
  ]);
  const items = [...articles, ...personal]
    .toSorted((a, b) => b.createdAt - a.createdAt)
    .slice(0, 20);
  return { items, through: items[0]?.createdAt ?? null };
}
