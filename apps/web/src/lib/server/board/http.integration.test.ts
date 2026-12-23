import { boardPostingState } from "./posting";
import { env } from "cloudflare:workers";
import { deletionSql } from "@tetraboard/account-deletion";
import { beforeEach, expect, test } from "vitest";
import type {
  BoardTopicResponse,
  BoardTopicsResponse,
  BoardWriteResponse,
} from "#lib/board/types.ts";
import type { Session } from "../account/session";
import { listNotifications } from "../notifications/list.ts";
import { updateNotificationSetting } from "../notifications/settings.ts";
import {
  createTopicResponse,
  deletePostResponse,
  listTopicsResponse,
  replyResponse,
  topicResponse,
} from "./http";
import { listTopicsStatement } from "./read";

const start = 100_000_000;
const interval = 30_000;
const day = 86_400_000;
const url = new URL("https://test.example/api/board/topics");

beforeEach(async () => {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM notifications WHERE kind = 'reply'"),
    env.DB.prepare("DELETE FROM board_posts"),
    env.DB.prepare("DELETE FROM board_topics"),
  ]);
});

test("返信通知は未読ならまとめ、既読後は新しい返信から始める", async () => {
  const author = await account();
  const replier = await account();
  const { number } = await success(await create(author));
  const row = () =>
    env.DB.prepare("SELECT from_seq, created_at FROM notifications WHERE topic_id = ?")
      .bind(number)
      .first();
  await success(await reply(author, number, start + interval));
  expect(await row()).toBeNull();
  const first = start + interval + 1;
  const request = input();
  await success(await reply(replier, number, first, request));
  await success(await reply(replier, number, first + interval, request), 200);
  expect(await row()).toEqual({ from_seq: 3, created_at: first });
  await success(await reply(replier, number, first + interval));
  expect(await row()).toEqual({ from_seq: 3, created_at: first + interval });
  await env.DB.prepare("INSERT INTO notification_state (account_id, seen_at) VALUES (?, ?)")
    .bind(author.accountId, first + interval)
    .run();
  await success(await reply(replier, number, first + interval * 2));
  expect(await row()).toEqual({ from_seq: 5, created_at: first + interval * 2 });

  await updateNotificationSetting(env.DB, author.accountId, "replies", false);
  expect(await row()).toBeNull();
  await success(await reply(replier, number, first + interval * 3));
  expect(await row()).toBeNull();
  await env.DB.prepare("DELETE FROM accounts WHERE id = ?").bind(author.accountId).run();
  await success(await reply(replier, number, first + interval * 4));
  expect(await row()).toBeNull();
});

test("返信の削除と退会で通知を直し、最初の書き込みを消したら通知も消す", async () => {
  const author = await account();
  const firstReplier = await account();
  const secondReplier = await account();
  const { number, post: topic } = await success(await create(author));
  await env.DB.prepare(
    "INSERT INTO profiles (account_id, display_name, updated_at) VALUES (?, '返信の人', 0)",
  )
    .bind(firstReplier.accountId)
    .run();
  await success(await reply(firstReplier, number, start + 1));
  const { post: second } = await success(await reply(secondReplier, number, start + 2));
  const cookies = { get: () => undefined };
  const notices = async () =>
    (await listNotifications(env.DB, author.accountId, cookies, start + interval * 2)).items.filter(
      (item) => item.kind === "reply",
    );
  expect(await notices()).toMatchObject([{ count: 2, authors: 2, firstSeq: 2, unread: true }]);
  const guest = await account(false);
  await env.DB.prepare(`
    INSERT INTO notifications (account_id, kind, created_at, topic_id, from_seq)
    VALUES (?, 'reply', ?, ?, 2)
  `)
    .bind(guest.accountId, start + 2, number)
    .run();
  const guestItems = (
    await listNotifications(env.DB, guest.accountId, cookies, start + interval * 2)
  ).items;
  expect(guestItems.every((item) => item.kind !== "reply")).toBe(true);
  await env.DB.prepare("DELETE FROM notifications WHERE account_id = ?")
    .bind(guest.accountId)
    .run();
  expect((await remove(secondReplier, second!.id, start + 3)).status).toBe(204);
  expect(await notices()).toMatchObject([{ count: 1, author: "返信の人", createdAt: start + 1 }]);
  await env.DB.prepare(
    "INSERT INTO sessions (token_hash, account_id, created_at, expires_at, max_age_ms) VALUES ('reply-deletion', ?, 0, ?, ?)",
  )
    .bind(firstReplier.accountId, start + interval, interval)
    .run();
  await env.DB.batch(
    deletionSql().map((sql) =>
      env.DB.prepare(sql).bind(firstReplier.accountId, start + 4, "reply-deletion"),
    ),
  );
  expect(await notices()).toEqual([]);
  const stored = () =>
    env.DB.prepare("SELECT id FROM notifications WHERE topic_id = ?").bind(number).first();
  expect(await stored()).toBeNull();
  await success(await reply(secondReplier, number, start + 2 + interval));
  expect(await stored()).not.toBeNull();
  expect((await remove(author, topic!.id, start + 3 + interval)).status).toBe(204);
  expect(await stored()).toBeNull();
});

async function account(member = true): Promise<Session> {
  const accountId = crypto.randomUUID();
  await env.DB.prepare("INSERT INTO accounts VALUES (?, 0)").bind(accountId).run();
  if (member) {
    await env.DB.prepare("INSERT INTO account_identities VALUES ('google', ?1, ?1, 0)")
      .bind(accountId)
      .run();
  }
  return { accountId, tokenHash: "", suspension: null };
}

const options = (now: number) => ({ db: env.DB, now: () => now, newId: () => crypto.randomUUID() });
const input = () => ({ requestId: crypto.randomUUID(), kind: "free", title: "題", body: "本文" });

function post(target: URL, data: object) {
  return new Request(target, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
}

function create(session: Session | null, now = start, data: object = input()) {
  return createTopicResponse(post(url, data), url, session, options(now));
}

function reply(session: Session, number: number, now = start, data = input()) {
  const target = new URL(`${url}/${number}/posts`);
  return replyResponse(post(target, data), target, String(number), session, options(now));
}

function remove(session: Session, id: string, now: number) {
  return deletePostResponse(id, session, options(now));
}

async function success(response: Response, status = 201): Promise<BoardWriteResponse> {
  expect(response.status).toBe(status);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  return response.json();
}

async function rejected(response: Response, status: number, code: string) {
  expect(response.status).toBe(status);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(await response.json()).toMatchObject({ error: { code } });
}

async function list(
  now = start,
  search = "",
  session: Session | null = null,
): Promise<BoardTopicsResponse> {
  const response = await listTopicsResponse(new URL(search || url, url), session, options(now));
  expect(response.status).toBe(200);
  return response.json();
}

async function detail(
  number: number,
  after = 0,
  session: Session | null = null,
): Promise<BoardTopicResponse> {
  const response = await topicResponse(
    new URL(`?after=${after}`, url),
    String(number),
    session,
    options(start),
  );
  expect(response.status).toBe(200);
  return response.json();
}

async function expectTopicTotals(number: number) {
  const row = await env.DB.prepare(`
    SELECT t.live_posts, t.sort_at, COUNT(p.id) AS posts, MAX(t.listed_at, COALESCE(MAX(p.created_at), t.listed_at)) AS latest
    FROM board_topics t LEFT JOIN board_posts p ON p.topic_id = t.id AND p.deleted_at IS NULL
    WHERE t.id = ? GROUP BY t.id
  `)
    .bind(number)
    .first<{ live_posts: number; sort_at: number; posts: number; latest: number }>();
  expect(row).toMatchObject({ live_posts: row?.posts, sort_at: row?.latest });
}

test("自由の話題を作り、同じ送信の応答を再利用する", async () => {
  const member = await account();
  const data = {
    ...input(),
    title: " 題 ",
    body: "👩‍💻".repeat(201) + "\r\n\r\n\r次 https://tetraboard.net/board/3",
  };
  const responses = await Promise.all([create(member, start, data), create(member, start, data)]);
  responses.sort((a, b) => b.status - a.status);
  const created = await success(responses[0]!);
  expect(await success(responses[1]!, 200)).toEqual(created);
  expect(await success(await create(member, start, { ...data, title: "", body: 3 }), 200)).toEqual(
    created,
  );
  expect(created.post).toMatchObject({ seq: 1, body: data.body.replace("\r\n\r\n\r", "\n\n") });
  expect((await list()).topics).toEqual([
    expect.objectContaining({
      number: created.number,
      title: "題",
      gameId: null,
      replies: 0,
      author: created.post?.author,
      preview: "👩‍💻".repeat(200),
    }),
  ]);
  expect((await detail(created.number, 0, member)).posts).toEqual([created.post]);
  await expectTopicTotals(created.number);
});

test("一覧と詳細は公開プロフィールと閲覧者本人の書き込みを返す", async () => {
  const author = await account();
  const replier = await account();
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO profiles (account_id, display_name, handle, updated_at) VALUES (?, '掲示板の人', 'board_writer', 0)",
    ).bind(author.accountId),
    env.DB.prepare(`
      INSERT INTO premium_subscriptions (subscription_id, account_id, status, plan,
        current_period_start, current_period_end, cancel_at_period_end, updated_at)
      VALUES (?1, ?1, 'active', 'month', 0, ?2, 1, 0)
    `).bind(author.accountId, Date.now() + day),
  ]);
  const { number, post: first } = await success(await create(author));
  const { post: second } = await success(await reply(replier, number, start + 1));
  const profile = { name: "掲示板の人", handle: "board_writer", premium: true };
  expect(first).toMatchObject({ mine: true, author: profile });
  expect(second).toMatchObject({ mine: true, author: { handle: null } });
  expect(second?.author).not.toHaveProperty("premium");

  for (const [session, mine, replyMine] of [
    [author, true, false],
    [replier, false, true],
    [null, false, false],
  ] as const) {
    const listing = await list(start + 1, "", session);
    expect(listing.topics).toMatchObject([{ number, mine, author: profile }]);
    const view = await detail(number, 0, session);
    expect(view.topic).toMatchObject({ mine, author: profile });
    expect(view.posts).toMatchObject([{ mine, author: profile }, { mine: replyMine }]);
    for (const accountId of [author.accountId, replier.accountId]) {
      expect(JSON.stringify([listing, view])).not.toContain(accountId);
    }
  }
  expect((await remove(author, first!.id, start + 2)).status).toBe(204);
  expect((await list(start + 2, "", author)).topics).toMatchObject([
    { number, mine: false, deleted: true, author: null },
  ]);
  expect(await detail(number, 0, author)).toMatchObject({
    topic: { mine: false, deleted: true, author: null },
    posts: [{ mine: false }],
  });
});

test("形、題、本文、URL、認証、停止を確かめる", async () => {
  const member = await account();
  for (const [change, code] of [
    [{ requestId: "bad" }, "invalid_request"],
    [{ gameId: "unknown" }, "invalid_request"],
    [{ kind: "match", match: { publicId: "0000000001", step: 10_001 } }, "invalid_request"],
    [{ title: "a".repeat(41) }, "invalid_title"],
    [{ title: "abc.com" }, "invalid_title"],
    [{ body: "a".repeat(1001) }, "invalid_body"],
    [{ body: "本文\u2028" }, "invalid_body"],
    [{ body: "外のサイトは ｅｘａｍｐｌｅ．ｃｏｍ" }, "url_not_allowed"],
  ] as const) {
    await rejected(await create(member, start, { ...input(), ...change }), 400, code);
  }
  await rejected(await create(null), 401, "unauthenticated");
  await rejected(await create(await account(false)), 403, "login_required");
  await rejected(
    await create({ ...member, suspension: { reason: "spam", endsAt: null } }),
    403,
    "account_suspended",
  );
  await rejected(
    await create(member, start, { ...input(), padding: "a".repeat(16 * 1024) }),
    400,
    "invalid_request",
  );
  const accepted = await success(
    await create(member, start, { ...input(), padding: "a".repeat(9000) }),
  );
  expect(accepted.post?.body).toBe("本文");
});

test("対局の札を保存し、最初の書き込みが消えるまで 1 件に制限する", async () => {
  const member = await account();
  const publicId = "0000000001";
  const data = { ...input(), kind: "match", gameId: "shogi", match: { publicId, step: 10_000 } };
  await rejected(await create(member, start, data), 404, "match_not_found");
  await env.DB.prepare(`INSERT INTO matches
    (id, public_id, game_id, rules_version, settings, seat_count, started_at, ended_at, outcome_detail)
    VALUES ('match', ?, 'reversi', 1, '{}', 2, 0, 1, '{}')`)
    .bind(publicId)
    .run();
  const rival = await account();
  const results = await Promise.all([
    create(member, start, data),
    create(rival, start, { ...data, requestId: crypto.randomUUID() }),
  ]);
  const created = await success(results.find((r) => r.status === 201)!);
  expect(await results.find((r) => r.status === 409)?.json()).toEqual({
    error: { code: "match_topic_exists", number: created.number },
  });
  expect((await detail(created.number)).topic).toMatchObject({
    gameId: "reversi",
    match: data.match,
  });
  const owner = await env.DB.prepare("SELECT author_account_id FROM board_posts WHERE id = ?")
    .bind(created.post!.id)
    .first<string>("author_account_id");
  expect((await remove({ ...member, accountId: owner! }, created.post!.id, start + 1)).status).toBe(
    204,
  );
  await success(
    await create(member, start + interval, { ...data, requestId: crypto.randomUUID() }),
  );
});

test("上限を同時送信と削除済みの書き込みにも適用する", async () => {
  const member = await account();
  const results = await Promise.all([create(member), create(member)]);
  const created = await success(results.find((r) => r.status === 201)!);
  const rateLimited = results.find((r) => r.status === 429)!;
  expect(rateLimited.headers.get("Retry-After")).toBe("30");
  await rejected(rateLimited, 429, "board_limit");
  expect((await remove(member, created.post!.id, start + 1)).status).toBe(204);
  await rejected(await create(member, start + interval - 1), 429, "board_limit");
  for (let offset = 1; offset < 5; offset++)
    await success(await create(member, start + offset * interval));
  const capped = await create(member, start + 5 * interval);
  expect(capped.headers.get("Retry-After")).toBe("86250");
  await rejected(capped, 429, "board_topic_limit");
  await success(await create(member, start + day));
});

test("返信で上がり、本人の削除で戻り、残った返信だけを表示する", async () => {
  const author = await account();
  const replier = await account();
  const first = await success(await create(author));
  const second = await success(await create(author, start + interval));
  const data = input();
  const added = await success(await reply(replier, first.number, start + interval + 1, data));
  expect(
    await success(await reply(replier, first.number, start + interval + 1, data), 200),
  ).toEqual(added);
  await rejected(await reply(replier, second.number, start + interval + 1), 429, "board_limit");
  expect((await list(start + interval + 1)).topics.map(({ number }) => number)).toEqual([
    first.number,
    second.number,
  ]);
  await expectTopicTotals(first.number);
  await rejected(await remove(author, added.post!.id, start + interval + 2), 404, "post_not_found");
  for (let repeat = 0; repeat < 2; repeat++) {
    expect((await remove(replier, added.post!.id, start + interval + 2)).status).toBe(204);
  }
  expect((await list(start + interval + 2)).topics.map(({ number }) => number)).toEqual([
    second.number,
    first.number,
  ]);
  await expectTopicTotals(first.number);

  const remaining = await success(await reply(replier, first.number, start + 2 * interval + 1));
  expect(remaining.post?.seq).toBe(3);
  const suspended = { ...author, suspension: { reason: "spam", endsAt: null } } as const;
  await rejected(
    await reply(suspended, first.number, start + 2 * interval + 2),
    403,
    "account_suspended",
  );
  expect((await remove(suspended, first.post!.id, start + 2 * interval + 3)).status).toBe(204);
  const view = await detail(first.number);
  expect(view.topic).toMatchObject({
    deleted: true,
    title: null,
    author: null,
    preview: null,
    match: null,
    replies: 1,
  });
  expect(view.posts).toEqual([{ ...remaining.post, mine: false }]);
  await rejected(await reply(author, first.number, start + 2 * interval + 4), 409, "topic_deleted");
  expect((await remove(replier, remaining.post!.id, start + 2 * interval + 5)).status).toBe(204);
  await expectTopicTotals(first.number);
  await rejected(
    await topicResponse(url, String(first.number), null, options(start)),
    404,
    "topic_not_found",
  );
  await rejected(
    await reply(author, first.number, start + 2 * interval + 6),
    404,
    "topic_not_found",
  );
});

test("異なるアカウントの同時返信に別々の番号を振る", async () => {
  const { number } = await success(await create(await account()));
  const first = await account();
  const second = await account();
  const responses = await Promise.all([
    reply(first, number, start + 2),
    reply(second, number, start + 1),
  ]);
  const added = await Promise.all(responses.map((response) => success(response)));
  expect(added.map((result) => result.post?.seq).toSorted()).toEqual([2, 3]);
  expect((await detail(number)).topic).toMatchObject({ replies: 2, sortAt: start + 2 });
  await expectTopicTotals(number);
});

test.each([
  [null, "board_topics_sort"],
  ["reversi", "board_topics_game_sort"],
] as const)("一覧（ゲーム %s）は表示対象の部分索引を使う", async (game, index) => {
  const explain = {
    prepare: (sql: string) => env.DB.prepare(`EXPLAIN QUERY PLAN ${sql}`),
  } as D1Database;
  const { results } = await listTopicsStatement(explain, start, game, null, 3).all<{
    detail: string;
  }>();
  expect(results.map((row) => row.detail).join("\n")).toContain(`USING INDEX ${index}`);
});

test("大会の開始、空の表示期限、返信、一覧と詳細の続きを扱う", async () => {
  const member = await account();
  const { id } = (await env.DB.prepare(`INSERT INTO board_topics
    (kind, game_id, tournament_id, created_at, listed_at, sort_at, live_posts, empty_until)
    VALUES ('tournament', 'reversi', 'cup', 0, ?1, ?1, 0, ?2) RETURNING id`)
    .bind(start, start + 5)
    .first<{ id: number }>())!;
  expect((await list(start - 1)).topics).toEqual([]);
  expect((await list()).topics[0]).toMatchObject({ number: id, tournament: null, replies: 0 });
  expect((await list()).topics[0]).not.toHaveProperty("tournamentId");
  expect((await list(start + 5)).topics).toEqual([]);
  await rejected(await reply(member, id, start - 1), 409, "topic_closed");
  expect(await detail(id)).toMatchObject({
    topic: { tournament: null, lastPostAt: null },
    posts: [],
  });
  const added = await success(await reply(member, id, start));
  expect(added.post?.seq).toBe(1);
  expect((await list(start + 6)).topics[0]).toMatchObject({
    kind: "tournament",
    replies: 1,
    preview: null,
  });
  await expectTopicTotals(id);
  expect((await remove(member, added.post!.id, start + 7)).status).toBe(204);
  expect((await detail(id)).topic).toMatchObject({ deleted: false, replies: 0, sortAt: start });

  // 50 件の境目だけを確かめる。API の上限は別のテストで確認する。
  await env.DB.batch([
    env.DB.prepare(`WITH RECURSIVE seq(n) AS (VALUES (2) UNION ALL SELECT n+1 FROM seq WHERE n < 52)
      INSERT INTO board_posts (id, topic_id, seq, author_account_id, request_id, body, created_at)
      SELECT 'post-' || n, ?1, n, ?2, 'request-' || n, '本文', ?3 FROM seq`).bind(
      id,
      member.accountId,
      start + 8,
    ),
    env.DB.prepare("UPDATE board_topics SET live_posts = 51, sort_at = ?2 WHERE id = ?1").bind(
      id,
      start + 8,
    ),
  ]);
  await expectTopicTotals(id);
  const page = await detail(id);
  expect(page.posts.map(({ seq }) => seq)).toEqual(Array.from({ length: 50 }, (_, i) => i + 2));
  expect(page.nextAfter).toBe(51);
  expect(await detail(id, page.nextAfter!)).toMatchObject({
    posts: [{ seq: 52 }],
    nextAfter: null,
  });

  const tagged = await success(
    await create(member, start + 8 + interval, { ...input(), gameId: "reversi" }),
  );
  const untagged = await success(await create(await account(), start + 8 + interval));
  const now = start + 8 + interval;
  const first = await list(now, "?limit=1");
  expect(first.topics[0]?.number).toBe(untagged.number);
  const next = await list(now, `?before=${first.nextBefore}`);
  expect(next.topics.map(({ number }) => number)).toEqual([tagged.number, id]);
  expect(next.nextBefore).toBeNull();
  expect((await list(now, "?game=reversi")).topics.map(({ number }) => number)).toEqual([
    tagged.number,
    id,
  ]);
  for (const search of [
    "?before=16-2-3",
    "?before=1-9007199254740992",
    "?limit=21",
    "?game=invalid",
  ]) {
    await rejected(
      await listTopicsResponse(new URL(search, url), null, options(now)),
      400,
      "invalid_request",
    );
  }
});

test("掲示板の投稿停止と受付停止の順序、期限、再送と本人の削除", async () => {
  const member = await account();
  const guest = await account(false);
  const data = input();
  const original = await success(await create(member, start, data));
  const replyData = input();
  await success(await reply(member, original.number, start + interval, replyData));
  const now = start + interval * 2;
  await env.DB.batch([
    env.DB.prepare("INSERT INTO board_posting_bans VALUES (?, ?, 'admin', 0)").bind(
      member.accountId,
      now,
    ),
    env.DB.prepare("INSERT INTO board_settings VALUES (1, 'closed', 'admin', 0)"),
  ]);
  expect(await boardPostingState(env.DB, null, now)).toBe("unauthenticated");
  expect(await boardPostingState(env.DB, guest, now)).toBe("login_required");
  expect(await boardPostingState(env.DB, member, now)).toBe("board_closed");
  await success(await create(member, now, data), 200);
  await success(await reply(member, original.number, now, replyData), 200);
  await rejected(await create(member, now), 503, "board_closed");
  await rejected(await reply(member, 999, now), 503, "board_closed");
  await rejected(await reply(member, original.number, now - 1), 403, "board_banned");
  expect(await boardPostingState(env.DB, member, now - 1)).toBe("board_banned");
  await rejected(await create(member, now - 1, data), 403, "board_banned");
  await rejected(await reply(member, original.number, now - 1, replyData), 403, "board_banned");
  const suspended = { ...member, suspension: { reason: "spam", endsAt: null } } as const;
  expect(await boardPostingState(env.DB, suspended, now - 1)).toBe("account_suspended");
  await rejected(await create(suspended, now - 1), 403, "account_suspended");
  await rejected(await reply(suspended, 999, now - 1), 403, "account_suspended");
  const another = await account();
  await env.DB.prepare("DELETE FROM board_settings").run();
  const anotherTopic = await success(await create(another, now + 2));
  await env.DB.prepare("INSERT INTO board_settings VALUES (1, 'closed', 'admin', 0)").run();
  await rejected(await reply(another, anotherTopic.number, now + 3), 503, "board_closed");
  expect((await remove(member, original.post!.id, now - 1)).status).toBe(204);
  await rejected(await reply(another, original.number, now + interval + 2), 503, "board_closed");
  await env.DB.prepare("DELETE FROM board_settings").run();
  expect(await boardPostingState(env.DB, member, now)).toBe("open");
  await success(await create(member, now));
});

test("開始後でも中止された大会には返信を保存しない", async () => {
  const member = await account();
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO tournaments
      (id, number, game_id, kind, starts_at, ends_at, settings, created_at)
      VALUES ('reply-cup', 901, 'reversi', 'special', ?1, ?2, '{}', 0)`).bind(start, start + day),
    env.DB.prepare(`INSERT INTO board_topics
      (kind, game_id, tournament_id, created_at, listed_at, sort_at, live_posts, empty_until)
      VALUES ('tournament', 'reversi', 'reply-cup', 0, ?1, ?1, 0, ?2)`).bind(start, start + day),
  ]);
  const { id } = (await env.DB.prepare(
    "SELECT id FROM board_topics WHERE tournament_id = 'reply-cup'",
  ).first<{ id: number }>())!;
  await success(await reply(member, id, start + 1));
  await env.DB.prepare("UPDATE tournaments SET cancelled_at = ? WHERE id = 'reply-cup'")
    .bind(start + 2)
    .run();
  await rejected(await reply(member, id, start + interval + 1), 409, "topic_closed");

  expect(
    await env.DB.prepare("SELECT COUNT(*) AS count FROM board_posts WHERE topic_id = ?")
      .bind(id)
      .first("count"),
  ).toBe(1);
  expect(
    await env.DB.prepare("SELECT live_posts, sort_at FROM board_topics WHERE id = ?")
      .bind(id)
      .first(),
  ).toEqual({ live_posts: 1, sort_at: start + 1 });
});
