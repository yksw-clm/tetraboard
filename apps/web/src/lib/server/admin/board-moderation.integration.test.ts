import { env } from "cloudflare:workers";
import { beforeEach, expect, test } from "vitest";
import { boardSwitch, setBoardSwitch } from "../board/settings";
import { deletePost } from "../board/deletion";
import { moderateBoardBan, readAdminBoardBan } from "./board-bans";
import { deleteBoardPost } from "./board-posts";
import { reportDetails } from "./reports";
import { findAdminUser } from "./user-detail";

const operator = { adminId: "admin", admins: new Set(["admin", "other-admin"]) };
const now = 100_000_000;
const day = 86_400_000;

beforeEach(async () => {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM board_posting_bans"),
    env.DB.prepare("DELETE FROM board_settings"),
    env.DB.prepare("DELETE FROM moderation_actions"),
    env.DB.prepare("DELETE FROM reports"),
  ]);
});

async function account(id: string, member = true) {
  await env.DB.prepare("INSERT INTO accounts VALUES (?, 0)").bind(id).run();
  if (member)
    await env.DB.prepare("INSERT INTO account_identities VALUES ('google', ?1, ?1, 0)")
      .bind(id)
      .run();
}

async function openReport(postId: string, author = "writer", reporter = "reporter") {
  await env.DB.prepare(`
    INSERT INTO reports
      (id, reporter_id, target_kind, target_id, target_account_id, snapshot, reason, dedup_key, created_at)
    VALUES (?1 || ?2, ?2, 'board_post', ?1, ?3, '{}', 'spam', 'board_post:' || ?1, ?4)
  `)
    .bind(postId, reporter, author, now)
    .run();
}

const getTopics = () =>
  env.DB.prepare(`
    SELECT title, t.deleted_at, live_posts, sort_at, COUNT(p.id) AS posts,
      MAX(t.listed_at, COALESCE(MAX(p.created_at), t.listed_at)) AS latest
    FROM board_topics t LEFT JOIN board_posts p ON p.topic_id = t.id AND p.deleted_at IS NULL
    GROUP BY t.id ORDER BY t.id
  `).all();

test("運営の削除は本人の削除と同じ集計になり、未対応の通報を片付ける", async () => {
  const postId = crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare(`
      INSERT INTO board_topics (id, kind, title, author_account_id, request_id, created_at, listed_at, sort_at, live_posts)
      VALUES (1, 'free', '題', 'writer', 'a', 1, 1, 3, 3),
        (2, 'free', '題', 'writer', 'b', 1, 1, 3, 3)
    `),
    env.DB.prepare(`
      INSERT INTO board_posts (id, topic_id, seq, author_account_id, request_id, body, created_at)
      VALUES (?1, 1, 1, 'writer', 'a', '本文', 1),
        ('reply1', 1, 2, 'writer', 'ar', '返信', 2),
        ('latest1', 1, 3, 'writer', 'as', '最後の返信', 3),
        ('original2', 2, 1, 'writer', 'b', '本文', 1),
        ('reply2', 2, 2, 'writer', 'br', '返信', 2),
        ('latest2', 2, 3, 'writer', 'bs', '最後の返信', 3)
    `).bind(postId),
  ]);
  await openReport(postId);
  await openReport(postId, "writer", "another");
  const input = { id: postId, adminId: operator.adminId, memo: "運営メモ", now };
  expect(await deleteBoardPost(env.DB, input)).toBe(true);
  expect(await deletePost(env.DB, "writer", "original2", now)).toBe(true);
  const first = { title: null, deleted_at: now, live_posts: 2, sort_at: 3, posts: 2, latest: 3 };
  expect((await getTopics()).results).toEqual([first, first]);
  expect(await deleteBoardPost(env.DB, { ...input, id: "latest1" })).toBe(true);
  expect(await deletePost(env.DB, "writer", "latest2", now)).toBe(true);
  const last = { ...first, live_posts: 1, sort_at: 2, posts: 1, latest: 2 };
  expect((await getTopics()).results).toEqual([last, last]);

  expect(await deleteBoardPost(env.DB, input)).toBe(false);
  const logged = await env.DB.prepare("SELECT * FROM moderation_actions WHERE target_id = ?")
    .bind(postId)
    .all();
  expect(logged.results).toEqual([
    expect.objectContaining({
      action: "delete_board_post",
      target_kind: "board_post",
      report_count: 2,
      memo: input.memo,
      detail: '{"topicId":1,"seq":1}',
    }),
  ]);
  const details = await reportDetails(
    env.DB,
    env.GAME_ROOM,
    "resolved",
    { kind: "board_post", id: postId },
    now,
  );
  expect(details?.boardPost).toMatchObject({ deleted_by: "admin", title: null });
  expect(details?.reports).toHaveLength(2);
  expect(details?.actions).toHaveLength(1);
  const resolved = await env.DB.prepare("SELECT DISTINCT action_id, handled_at FROM reports").all();
  expect(resolved.results).toEqual([{ action_id: logged.results[0]?.id, handled_at: now }]);
});

test("掲示板の投稿を止め、期間を変え、解除する", async () => {
  const id = "writer";
  await account(id);
  const postId = crypto.randomUUID();
  await openReport(postId);
  const report = { kind: "board_post", id: postId } as const;
  const ban = (form: FormData, at: number) =>
    moderateBoardBan(env.DB, {
      ...operator,
      id,
      action: "boardBan",
      form,
      now: at,
    });
  const sevenDays = new FormData();
  sevenDays.set("period", "7d");
  expect(await ban(sevenDays, now)).toBeNull();
  expect(await readAdminBoardBan(env.DB, id, now, operator)).toMatchObject({
    active: { endsAt: now + 7 * day, startsAt: now, adminId: operator.adminId },
    count: 1,
    blocked: null,
  });
  const form = new FormData();
  form.set("period", "30d");
  form.set("memo", "期間を変更");
  expect(
    await moderateBoardBan(env.DB, {
      ...operator,
      id,
      action: "boardBan",
      form,
      now: now + 1,
      report,
    }),
  ).toBeNull();
  expect(await readAdminBoardBan(env.DB, id, now + 1, operator)).toMatchObject({
    active: { endsAt: now + 1 + 30 * day, memo: "期間を変更", startsAt: now + 1 },
    count: 1,
  });
  const details = await reportDetails(env.DB, env.GAME_ROOM, "resolved", report, now + 1);
  expect(details?.reports).toHaveLength(1);
  expect(details?.actions).toEqual([
    expect.objectContaining({
      action: "board_ban",
      detail: JSON.stringify({ endsAt: now + 1 + 30 * day, changed: true }),
    }),
  ]);
  await openReport(postId, id, "another");
  expect(
    await moderateBoardBan(env.DB, {
      ...operator,
      id,
      action: "boardUnban",
      form: new FormData(),
      now: now + 2,
      report,
    }),
  ).toBeNull();
  expect(await readAdminBoardBan(env.DB, id, now + 2, operator)).toMatchObject({
    active: null,
    count: 1,
  });
  expect(
    (await reportDetails(env.DB, env.GAME_ROOM, "open", report, now + 2))?.reports,
  ).toHaveLength(1);
  expect(await findAdminUser(env.DB, id, "received", "", now + 2)).toMatchObject({
    content: {
      rows: [
        expect.objectContaining({ target_kind: "board_post" }),
        expect.objectContaining({ target_kind: "board_post" }),
      ],
    },
  });
  expect(await findAdminUser(env.DB, id, "actions", "", now + 2)).toMatchObject({
    content: {
      rows: [
        expect.objectContaining({ action: "board_unban" }),
        expect.objectContaining({ action: "board_ban", report_count: 1 }),
        expect.objectContaining({ action: "board_ban", report_count: 0 }),
      ],
    },
  });
});

test("掲示板の停止の対象を確かめ、期限切れの行を 100 行まで片付ける", async () => {
  await account("active-writer");
  await account("guest", false);
  await account("legacy");
  await account("merged");
  await account("deleted");
  await env.DB.batch([
    env.DB.prepare("INSERT INTO deleted_accounts VALUES ('deleted', 0)"),
    env.DB.prepare("INSERT INTO legacy_record_accounts VALUES ('legacy', '旧版')"),
    env.DB.prepare("INSERT INTO account_merges VALUES ('merged', 'active-writer', 0)"),
  ]);
  const form = new FormData();
  form.set("period", "7d");
  for (const [id, message] of [
    ["admin", "自分の利用は止められません。"],
    ["other-admin", "管理者は止められません。"],
    ["guest", "ゲストは書けないので止めません。"],
    ["legacy", "旧版の記録だけの人は止められません。"],
    ["merged", "統合先のユーザーを選んでください。"],
    ["deleted", "退会した人は止められません。"],
    ["missing", "掲示板の投稿を止められるユーザーを選んでください。"],
  ]) {
    if (id === "admin" || id === "other-admin") await account(id);
    expect(
      await moderateBoardBan(env.DB, {
        ...operator,
        id: id!,
        action: "boardBan",
        now,
        form,
      }),
    ).toMatchObject({ status: 400, data: { message } });
  }
  await env.DB.batch([
    env.DB.prepare(`WITH RECURSIVE n(i) AS (VALUES (1) UNION ALL SELECT i + 1 FROM n WHERE i < 101)
      INSERT INTO accounts SELECT 'expired-' || i, 0 FROM n`),
    env.DB.prepare(`INSERT INTO board_posting_bans
      SELECT id, ?1, 'admin', 0 FROM accounts WHERE id LIKE 'expired-%'`).bind(now),
  ]);
  expect(
    await moderateBoardBan(env.DB, {
      ...operator,
      id: "active-writer",
      action: "boardBan",
      now,
      form,
    }),
  ).toBeNull();
  expect(
    await env.DB.prepare(
      "SELECT COUNT(*) AS count FROM board_posting_bans WHERE account_id LIKE 'expired-%'",
    ).first("count"),
  ).toBe(1);
});

test("掲示板の受付を切り替え、同じ状態では時刻も記録も変えない", async () => {
  expect(await boardSwitch(env.DB)).toEqual({ state: "open", updated_by: null, updated_at: null });
  await setBoardSwitch(env.DB, "open", "admin", now);
  await setBoardSwitch(env.DB, "closed", "admin", now + 1);
  await setBoardSwitch(env.DB, "closed", "another", now + 2);
  expect(await boardSwitch(env.DB)).toEqual({
    state: "closed",
    updated_by: "admin",
    updated_at: now + 1,
  });
  await setBoardSwitch(env.DB, "open", "admin", now + 3);
  const { results } = await env.DB.prepare(
    "SELECT action, target_kind, target_id, detail FROM moderation_actions ORDER BY created_at",
  ).all();
  const action = { action: "set_board_switch", target_kind: "board_settings", target_id: "board" };
  expect(results).toEqual([
    { ...action, detail: '{"from":"open","to":"closed"}' },
    { ...action, detail: '{"from":"closed","to":"open"}' },
  ]);
});

const readOwnerNotifications = () =>
  env.DB.prepare("SELECT created_at FROM notifications WHERE account_id = 'topic-owner'").all();

test("運営が返信を消すと、話題を作った人への返信の知らせも直る", async () => {
  await account("topic-owner");
  await account("replier");
  await env.DB.batch([
    env.DB.prepare(`
      INSERT INTO board_topics (id, kind, title, author_account_id, request_id, created_at, listed_at, sort_at, live_posts)
      VALUES (31, 'free', '題', 'topic-owner', 'n31', 1, 1, 3, 3)
    `),
    env.DB.prepare(`
      INSERT INTO board_posts (id, topic_id, seq, author_account_id, request_id, body, created_at)
      VALUES ('n31-1', 31, 1, 'topic-owner', 'n31a', '本文', 1),
        ('n31-2', 31, 2, 'replier', 'n31b', '返信', 2),
        ('n31-3', 31, 3, 'replier', 'n31c', '返信', 3)
    `),
    env.DB.prepare(`
      INSERT INTO notifications (account_id, kind, created_at, topic_id, from_seq)
      VALUES ('topic-owner', 'reply', 3, 31, 2)
    `),
  ]);
  const input = { adminId: operator.adminId, memo: null, now };
  expect(await deleteBoardPost(env.DB, { ...input, id: "n31-3" })).toBe(true);
  expect((await readOwnerNotifications()).results).toEqual([{ created_at: 2 }]);
  expect(await deleteBoardPost(env.DB, { ...input, id: "n31-2" })).toBe(true);
  expect((await readOwnerNotifications()).results).toEqual([]);
});
