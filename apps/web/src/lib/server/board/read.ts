import type { BoardAuthor, BoardPost, BoardTopic } from "#lib/board/types.ts";
import { BOARD_PREVIEW_MAX } from "#lib/board/text.ts";
import { profileRows, readPlayers } from "../profile/players";

type TopicRow = {
  kind: BoardTopic["kind"];
  game_id: string | null;
  title: string | null;
  match_public_id: string | null;
  match_step: number | null;
  live_posts: number;
  sort_at: number;
  created_at: number;
  deleted_at: number | null;
  first_body: string | null;
  last_post_at: number | null;
  source_id: string | null;
  number: number;
  tournament_number: number | null;
  tournament_starts_at: number | null;
  tournament_ends_at: number | null;
  tournament_cancelled_at: number | null;
};

export type PostRow = {
  post_id: string;
  topic_id: number;
  seq: number;
  body: string;
  created_at: number;
  deleted_at: number | null;
  source_id: string;
};

const segmenter = new Intl.Segmenter("ja", { granularity: "grapheme" });

function preview(body: string): string {
  let count = 0;
  for (const { index } of segmenter.segment(body)) {
    if (count++ === BOARD_PREVIEW_MAX) return body.slice(0, index);
  }
  return body;
}

function readAuthor(row: TopicRow | PostRow): BoardAuthor | null {
  if (row.source_id === null) return null;
  const { name, avatar, handle, premium } = readPlayers([row]).get(row.source_id)!;
  return { name, avatar, handle, ...(premium ? { premium } : {}) };
}

function readTopic(row: TopicRow, viewerId: string | null): BoardTopic {
  return {
    number: row.number,
    kind: row.kind,
    gameId: row.game_id,
    author: readAuthor(row),
    mine: viewerId !== null && row.source_id === viewerId && row.deleted_at === null,
    title: row.title,
    preview: row.first_body === null ? null : preview(row.first_body),
    match:
      row.deleted_at === null && row.match_public_id !== null && row.match_step !== null
        ? { publicId: row.match_public_id, step: row.match_step }
        : null,
    tournament:
      row.tournament_number === null
        ? null
        : {
            number: row.tournament_number,
            startsAt: row.tournament_starts_at!,
            endsAt: row.tournament_ends_at!,
            cancelled: row.tournament_cancelled_at !== null,
          },
    replies: row.live_posts - Number(row.first_body !== null),
    lastPostAt: row.last_post_at,
    sortAt: row.sort_at,
    createdAt: row.created_at,
    deleted: row.deleted_at !== null,
  };
}

export function readPost(row: PostRow, viewerId: string | null): BoardPost {
  return {
    id: row.post_id,
    seq: row.seq,
    author: readAuthor(row)!,
    mine: row.source_id === viewerId,
    body: row.body,
    createdAt: row.created_at,
  };
}

const topicSelect = `
  SELECT t.id AS number, t.kind, t.game_id, t.title, t.match_public_id, t.match_step,
    t.live_posts, t.sort_at, t.created_at, t.deleted_at, first.body AS first_body,
    CASE
      WHEN t.live_posts = 0 THEN NULL
      WHEN t.kind = 'tournament' AND t.sort_at = t.listed_at
        THEN (SELECT MAX(created_at) FROM board_posts WHERE topic_id = t.id AND deleted_at IS NULL)
      ELSE t.sort_at
    END AS last_post_at,
    CASE WHEN t.deleted_at IS NULL THEN t.author_account_id END AS source_id,
    tr.number AS tournament_number, tr.starts_at AS tournament_starts_at,
    tr.ends_at AS tournament_ends_at, tr.cancelled_at AS tournament_cancelled_at
  FROM board_topics t
  LEFT JOIN tournaments tr ON tr.id = t.tournament_id
  LEFT JOIN board_posts first ON first.topic_id = t.id AND first.seq = 1
    AND first.deleted_at IS NULL AND t.kind <> 'tournament'
`;

export const postColumns =
  "p.id AS post_id, p.topic_id, p.seq, p.body, p.created_at, p.deleted_at, p.author_account_id AS source_id";

export function listTopicsStatement(
  db: D1Database,
  now: number,
  game: string | null,
  before: [number, number] | null,
  limit: number,
  posted = false,
) {
  return profileRows(
    db,
    topicSelect +
      `
      WHERE t.sort_at <= ?1
        AND (t.live_posts > 0 OR t.kind = 'tournament')
        AND (t.live_posts > 0 OR (t.kind = 'tournament' AND t.empty_until > ?1))
        ${posted ? "AND t.live_posts > 0" : ""}
        ${game === null ? "" : "AND t.game_id = ?2"}
        ${before === null ? "" : "AND (t.sort_at, t.id) < (?3, ?4)"}
      ORDER BY t.sort_at DESC, t.id DESC LIMIT ?5`,
    "ORDER BY ids.sort_at DESC, ids.number DESC",
  ).bind(now, game, before?.[0] ?? null, before?.[1] ?? null, limit + 1);
}

export async function listTopics(
  db: D1Database,
  now: number,
  game: string | null,
  before: [number, number] | null,
  limit: number,
  viewerId: string | null,
) {
  const { results } = await listTopicsStatement(db, now, game, before, limit).all<TopicRow>();
  const topics = results.slice(0, limit).map((row) => readTopic(row, viewerId));
  const last = topics.at(-1);
  return {
    topics,
    nextBefore: last && results.length > limit ? `${last.sortAt}-${last.number}` : null,
  };
}

/** ロビーに出す、書き込みのある話題を新しく動いた順に 3 つ（ADR 0175 の決定 15 の 5）。 */
export async function lobbyTopics(db: D1Database, now: number, viewerId: string | null) {
  const { results } = await listTopicsStatement(db, now, null, null, 3, true).all<TopicRow>();
  return results.slice(0, 3).map((row) => readTopic(row, viewerId));
}

export async function getTopic(
  db: D1Database,
  number: number,
  after: number,
  viewerId: string | null,
) {
  const [topics, posts] = await db.batch([
    profileRows(
      db,
      topicSelect + " WHERE t.id = ?1 AND (t.live_posts > 0 OR t.kind = 'tournament')",
    ).bind(number),
    profileRows(
      db,
      "SELECT " +
        postColumns +
        " FROM board_posts p" +
        " WHERE p.topic_id = ?1 AND p.seq > ?2 AND p.deleted_at IS NULL ORDER BY p.seq LIMIT 51",
      "ORDER BY ids.seq",
    ).bind(number, after),
  ]);
  const row = topics?.results[0] as TopicRow | undefined;
  if (!row) return null;
  const page = (posts!.results as PostRow[]).slice(0, 50).map((post) => readPost(post, viewerId));
  return {
    topic: readTopic(row, viewerId),
    posts: page,
    nextAfter: posts!.results.length > 50 ? page[49]!.seq : null,
  };
}
