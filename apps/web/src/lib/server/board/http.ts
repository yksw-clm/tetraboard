import { isBoardId } from "#lib/board/id.ts";
import { replyNotification } from "../notifications/reply.ts";
import { isShortId } from "@tetraboard/short-id";
import { hasDisallowedUrl, parseBoardBody, parseBoardTitle } from "#lib/board/text.ts";
import type { BoardMatch, BoardWriteResponse } from "#lib/board/types.ts";
import { lobbyGame } from "#lib/lobby/catalog.ts";
import type { Session } from "../account/session";
import { profileRows } from "../profile/players";
import { readBody } from "../read-body";
import { boardHasIdentity, boardIsBanned } from "./posting";
import { boardIsClosed } from "./settings";
import { deletePost } from "./deletion";
import { getTopic, listTopics, postColumns, readPost, type PostRow } from "./read";

interface BoardDeps {
  db: D1Database;
  now(): number;
  newId(): string;
}

const NO_STORE = { "Cache-Control": "no-store" };
const BODY_BYTES = 16 * 1024;
const POST_INTERVAL = 30_000;
const TOPIC_WINDOW = 86_400_000;

function json(body: object, status = 200) {
  return Response.json(body, { status, headers: NO_STORE });
}

function failure(code: string, status = 400) {
  return json({ error: { code } }, status);
}

function limited(code: string, next: number, now: number) {
  return Response.json(
    { error: { code } },
    {
      status: 429,
      headers: { ...NO_STORE, "Retry-After": String(Math.ceil((next - now) / 1000)) },
    },
  );
}

function integer(value: string, min: number): number | null {
  if (!/^(0|[1-9][0-9]*)$/.test(value)) return null;
  const number = Number(value);
  return Number.isSafeInteger(number) && number >= min ? number : null;
}

function gameId(value: unknown): value is string {
  return typeof value === "string" && Boolean(lobbyGame(value));
}

function matchInput(value: unknown): BoardMatch | null {
  if (!value || typeof value !== "object" || !("publicId" in value) || !("step" in value))
    return null;
  const { publicId, step } = value;
  return typeof publicId === "string" &&
    isShortId(publicId) &&
    typeof step === "number" &&
    Number.isInteger(step) &&
    step >= 0 &&
    step <= 10_000
    ? { publicId, step }
    : null;
}

export async function listTopicsResponse(
  url: URL,
  session: Session | null,
  { db, now }: Pick<BoardDeps, "db" | "now">,
) {
  const game = url.searchParams.get("game");
  const limit = integer(url.searchParams.get("limit") ?? "20", 1);
  const before = url.searchParams.get("before");
  if (limit === null || limit > 20 || (game !== null && !gameId(game)))
    return failure("invalid_request");
  let cursor: [number, number] | null = null;
  if (before !== null) {
    const [time, id, extra] = before.split("-");
    const sortAt = integer(time ?? "", 0);
    const number = integer(id ?? "", 1);
    if (sortAt === null || number === null || extra !== undefined)
      return failure("invalid_request");
    cursor = [sortAt, number];
  }
  return json(await listTopics(db, now(), game, cursor, limit, session?.accountId ?? null));
}

export async function topicResponse(
  url: URL,
  topic: string,
  session: Session | null,
  { db }: Pick<BoardDeps, "db">,
) {
  const number = integer(topic, 1);
  const after = integer(url.searchParams.get("after") ?? "0", 0);
  if (number === null || after === null) return failure("invalid_request");
  const result = await getTopic(db, number, after, session?.accountId ?? null);
  if (!result) return failure("topic_not_found", 404);
  const { topic: detail, posts, nextAfter } = result;
  return json({ topic: detail, posts, nextAfter });
}

const recentPosts =
  "FROM board_posts WHERE author_account_id = ?1 AND created_at > ?3 - " + POST_INTERVAL;
const recentTopics =
  "FROM board_topics WHERE author_account_id = ?1 AND created_at > ?3 - " + TOPIC_WINDOW;
const matchingTopic =
  "FROM board_topics WHERE kind = 'match' AND match_public_id = ?4 AND deleted_at IS NULL";
const requestPost = "author_account_id = ?1 AND request_id = ?2";
const postLimit = "(SELECT MAX(created_at) " + recentPosts + ")";
const topicLimit =
  "(SELECT created_at " + recentTopics + " ORDER BY created_at DESC LIMIT 1 OFFSET 4)";

function writeState(db: D1Database, fields: string) {
  // 書き込めなかった場合も、保存済みの結果か、断る理由を同じ batch で読む。
  return profileRows(
    db,
    `
    SELECT ${postColumns}, ${boardHasIdentity} AS has_identity, ${postLimit} AS latest_post,
      ${boardIsBanned("?3")} AS banned, ${boardIsClosed} AS closed, ${fields}
    FROM (SELECT 1)
    LEFT JOIN board_posts p ON p.author_account_id = ?1 AND p.request_id = ?2
  `,
  );
}

function writeResult(row: PostRow, accountId: string, inserted: boolean) {
  const result: BoardWriteResponse = {
    number: row.topic_id,
    post: row.deleted_at === null ? readPost(row, accountId) : null,
  };
  return json(result, inserted ? 201 : 200);
}

function bodyError(body: string | null, url: URL) {
  if (body === null) return "invalid_body";
  return hasDisallowedUrl(body, url.origin) ? "url_not_allowed" : null;
}

type Eligibility = {
  has_identity: number;
  banned: number;
  closed: number;
  latest_post: number | null;
} & (PostRow | { post_id: null });

function authorError(session: Session, eligible: Eligibility, validation: string | null) {
  if (validation) return failure(validation);
  if (!eligible.has_identity) return failure("login_required", 403);
  if (session.suspension) return failure("account_suspended", 403);
  if (eligible.banned) return failure("board_banned", 403);
  if (eligible.closed) return failure("board_closed", 503);
  return null;
}

export async function createTopicResponse(
  request: Request,
  url: URL,
  session: Session | null,
  deps: BoardDeps,
) {
  const input = await readBody(request, false, BODY_BYTES);
  if (!input || !isBoardId(input.requestId)) return failure("invalid_request");

  const { kind, gameId: game } = input;
  const requestId = input.requestId.toLowerCase();
  const match = matchInput(input.match);
  const validShape =
    (game == null || gameId(game)) &&
    ((kind === "free" && input.match === undefined) || (kind === "match" && match !== null));
  const title = parseBoardTitle(input.title);
  const body = parseBoardBody(input.body);
  const validation = !validShape
    ? "invalid_request"
    : title === null
      ? "invalid_title"
      : bodyError(body, url);
  if (!session) return validation ? failure(validation) : failure("unauthenticated", 401);

  const { db } = deps;
  const now = deps.now();
  const accountId = session.accountId;
  const publicId = match?.publicId ?? null;
  const canWrite = Number(!validation && !session.suspension);
  const [, inserted, result] = await db.batch([
    db
      .prepare(`INSERT INTO board_topics
      (kind, game_id, title, author_account_id, request_id, match_public_id, match_step,
       created_at, listed_at, sort_at, live_posts)
      SELECT ?5, CASE WHEN ?5 = 'match' THEN (SELECT game_id FROM matches WHERE public_id = ?4) ELSE ?6 END,
        ?7, ?1, ?2, ?4, ?8, ?3, ?3, ?3, 1
      WHERE ?9 = 1 AND ${boardHasIdentity} AND NOT ${boardIsBanned("?3")} AND NOT ${boardIsClosed}
        AND (?4 IS NULL OR EXISTS (SELECT 1 FROM matches WHERE public_id = ?4))
        AND NOT EXISTS (SELECT 1 ${matchingTopic})
        AND NOT EXISTS (SELECT 1 FROM board_posts WHERE ${requestPost})
        AND NOT EXISTS (SELECT 1 ${recentPosts})
        AND NOT EXISTS (SELECT 1 ${recentTopics} LIMIT 1 OFFSET 4)`)
      .bind(
        accountId,
        requestId,
        now,
        publicId,
        typeof kind === "string" ? kind : null,
        typeof game === "string" ? game : null,
        title,
        match?.step ?? null,
        canWrite,
      ),
    db
      .prepare(`INSERT INTO board_posts (id, topic_id, seq, author_account_id, request_id, body, created_at)
      SELECT ?4, t.id, 1, ?1, ?2, ?5, ?3 FROM board_topics t
      WHERE t.author_account_id = ?1 AND t.request_id = ?2
        AND changes() = 1`)
      .bind(accountId, requestId, now, deps.newId(), body),
    writeState(
      db,
      `${topicLimit} AS fifth_topic, (SELECT id ${matchingTopic}) AS duplicate,
      (?4 IS NULL OR EXISTS (SELECT 1 FROM matches WHERE public_id = ?4)) AS match_exists`,
    ).bind(accountId, requestId, now, publicId),
  ]);
  const state = result!.results[0] as Eligibility & {
    fifth_topic: number | null;
    duplicate: number | null;
    match_exists: number;
  };
  if (state.post_id !== null && state.has_identity && !session.suspension && !state.banned)
    return writeResult(state, accountId, Boolean(inserted?.meta.changes));
  const error = authorError(session, state, validation);
  if (error) return error;
  if (!state.match_exists) return failure("match_not_found", 404);
  if (state.duplicate !== null)
    return json({ error: { code: "match_topic_exists", number: state.duplicate } }, 409);
  if (state.latest_post !== null)
    return limited("board_limit", state.latest_post + POST_INTERVAL, now);
  if (state.fifth_topic !== null)
    return limited("board_topic_limit", state.fifth_topic + TOPIC_WINDOW, now);
  throw new Error("Board topic insertion returned no post");
}

export async function replyResponse(
  request: Request,
  url: URL,
  topic: string,
  session: Session | null,
  deps: BoardDeps,
) {
  const number = integer(topic, 1);
  const input = await readBody(request, false, BODY_BYTES);
  if (number === null || !input || !isBoardId(input.requestId)) return failure("invalid_request");

  const body = parseBoardBody(input.body);
  const validation = bodyError(body, url);
  if (!session) return validation ? failure(validation) : failure("unauthenticated", 401);

  const { db } = deps;
  const now = deps.now();
  const accountId = session.accountId;
  const requestId = input.requestId.toLowerCase();
  const id = deps.newId();
  // 大会の話題だけ主キーで 1 行を読み、列の追加と中止 batch の書き込みを増やさない。
  const tournamentClosed = `CASE WHEN t.kind = 'tournament' THEN
    t.listed_at > ?3 OR EXISTS (
      SELECT 1 FROM tournaments WHERE id = t.tournament_id AND cancelled_at IS NOT NULL
    )
    ELSE 0 END`;
  const [inserted, , , result] = await db.batch([
    db
      .prepare(`INSERT INTO board_posts (id, topic_id, seq, author_account_id, request_id, body, created_at)
      SELECT ?5, t.id, COALESCE((SELECT MAX(seq) FROM board_posts WHERE topic_id = t.id), 0) + 1,
        ?1, ?2, ?6, ?3 FROM board_topics t
      WHERE t.id = ?4 AND t.deleted_at IS NULL AND (t.live_posts > 0 OR t.kind = 'tournament')
        AND NOT (${tournamentClosed})
        AND ?7 = 1 AND ${boardHasIdentity} AND NOT ${boardIsBanned("?3")} AND NOT ${boardIsClosed}
        AND NOT EXISTS (SELECT 1 FROM board_posts WHERE ${requestPost})
        AND NOT EXISTS (SELECT 1 ${recentPosts})`)
      .bind(
        accountId,
        requestId,
        now,
        number,
        id,
        body,
        Number(!validation && !session.suspension),
      ),
    db
      .prepare(`UPDATE board_topics SET live_posts = live_posts + 1, sort_at = MAX(sort_at, ?2)
      WHERE id = ?1 AND changes() = 1`)
      .bind(number, now),
    replyNotification(db, id),
    writeState(
      db,
      `(SELECT CASE
        WHEN deleted_at IS NOT NULL THEN 'deleted'
        WHEN (${tournamentClosed}) THEN 'closed'
        ELSE 'open'
      END
      FROM board_topics t WHERE id = ?4 AND (live_posts > 0 OR kind = 'tournament')) AS topic`,
    ).bind(accountId, requestId, now, number),
  ]);
  const state = result!.results[0] as Eligibility & { topic: "open" | "deleted" | "closed" | null };
  if (state.post_id !== null && state.has_identity && !session.suspension && !state.banned)
    return writeResult(state, accountId, Boolean(inserted?.meta.changes));
  const error = authorError(session, state, validation);
  if (error) return error;
  if (state.topic === null) return failure("topic_not_found", 404);
  if (state.topic === "deleted") return failure("topic_deleted", 409);
  if (state.topic === "closed") return failure("topic_closed", 409);
  if (state.latest_post !== null)
    return limited("board_limit", state.latest_post + POST_INTERVAL, now);
  throw new Error("Board reply insertion returned no post");
}

export async function deletePostResponse(
  id: string,
  session: Session | null,
  { db, now }: Pick<BoardDeps, "db" | "now">,
) {
  if (!session) return failure("unauthenticated", 401);
  if (!isBoardId(id) || !(await deletePost(db, session.accountId, id, now()))) {
    return failure("post_not_found", 404);
  }
  return new Response(null, { status: 204, headers: NO_STORE });
}
