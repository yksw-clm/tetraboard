import { avatarKind, imageKey, imageKinds } from "#lib/images/kinds.ts";
import { reversi } from "@tetraboard/reversi";
import { env, withEnv } from "cloudflare:workers";
import { expect, test, vi } from "vitest";
import { autoAvatar } from "#lib/profile/avatars.ts";
import { fakeStripe } from "../../../../test/fake-stripe";
import { DELETE } from "../../../routes/api/account/+server";
import { isAdmin } from "../admin/auth";
import { findAdminUser } from "../admin/user-detail";
import { completeLogin } from "../auth/login";
import { createTopicResponse, listTopicsResponse } from "../board/http";
import { loadOwnProfile, loadPlayers } from "../profile/players";
import { createGuest, resolveSession } from "./session";

const url = new URL("https://example.com/api/account");

async function remove(
  cookie = "",
  body: object = { confirm: "退会する" },
  { origin = url.origin, admin }: { origin?: string; admin?: string } = {},
) {
  const request = new Request(url, {
    method: "DELETE",
    headers: { Origin: origin, Cookie: cookie, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const { session } = await resolveSession(env.DB, request, Date.now());
  const recognizedAdmin = admin && (await isAdmin(env.DB, new Set([admin]), session));
  return DELETE({
    request,
    url,
    locals: { session, admin: recognizedAdmin ? admin : undefined },
  } as Parameters<typeof DELETE>[0]);
}

async function login(subject: string) {
  const result = await completeLogin({
    db: env.DB,
    request: new Request(url),
    session: null,
    token: undefined,
    provider: "google",
    subject,
    returnTo: "/",
    now: Date.now(),
  });
  expect(result.location).toBe("/");
  const cookie = result.cookies[0]!.split(";")[0]!;
  return { cookie, accountId: (await sessionFor(cookie))!.accountId };
}

async function sessionFor(cookie: string) {
  const request = new Request(url, { headers: { Cookie: cookie } });
  return (await resolveSession(env.DB, request, Date.now())).session;
}

async function fixture(subject: string) {
  const { accountId: id, cookie } = await login(subject);
  const { accountId: source } = await createGuest(env.DB, new Request(url), Date.now());
  const other = subject + "-other";
  const match = subject + "-match";
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts VALUES (?, 0)").bind(other),
    env.DB.prepare("INSERT INTO account_merges VALUES (?, ?, 0)").bind(source, id),
    env.DB.prepare(
      "INSERT INTO profiles (account_id, display_name, handle, avatar_preset, updated_at) VALUES (?, '設定した名前', ?, NULL, 0), (?, '統合元の名前', NULL, NULL, 0)",
    ).bind(id, subject, source),
    env.DB.prepare("INSERT INTO ratings VALUES (?, 'reversi', 1500, NULL, 1, 0)").bind(id),
    env.DB.prepare(`
      INSERT INTO feedback (id, account_id, kind, body, checked_by, created_at) VALUES
        (?1 || '-member', ?2, 'bug', 'member feedback', NULL, 0),
        (?1 || '-source', ?3, 'bug', 'source feedback', NULL, 0),
        (?1 || '-other', ?4, 'bug', 'other feedback', ?2, 0)
    `).bind(subject, id, source, other),
    env.DB.prepare(`
      INSERT INTO reports (id, reporter_id, target_kind, target_id, target_account_id, snapshot, reason, note, dedup_key, created_at) VALUES
        (?1 || '-sent', ?2, 'account', ?4, ?4, '{}', 'other', 'member note', ?1, 0),
        (?1 || '-source', ?3, 'account', ?4, ?4, '{}', 'other', 'source note', ?1, 0),
        (?1 || '-received', ?4, 'account', ?2, ?2, '{}', 'other', 'other note', ?1, 0)
    `).bind(subject, id, source, other),
    env.DB.prepare(`
      INSERT INTO matches (id, game_id, rules_version, settings, seat_count, started_at, ended_at, outcome_detail)
      VALUES (?, 'reversi', 1, '{}', 2, 0, 1, '{}')
    `).bind(match),
    env.DB.prepare(`
      INSERT INTO match_players (match_id, seat, kind, account_id, rank) VALUES
        (?1, 0, 'human', ?2, 1), (?1, 1, 'human', ?3, 2)
    `).bind(match, source, other),
    env.DB.prepare("INSERT INTO match_events VALUES (?, '[]')").bind(match),
    env.DB.prepare(
      "INSERT INTO rating_changes VALUES (?, ?, 'reversi', 1, 1500, 1510, NULL, NULL, 1)",
    ).bind(match, id),
  ]);
  return { id, source, other, match, cookie };
}

test("本人と統合元を退会させ、対局と通報の記録を残す", async () => {
  const subject = "deletion-success";
  const { id, source, other, cookie, match } = await fixture(subject);
  await env.DB.prepare("INSERT INTO handle_history VALUES (?, ?, 1)")
    .bind("former_player", id)
    .run();
  await env.DB.prepare("INSERT INTO legacy_profile_ids VALUES (?, ?)")
    .bind("00000000-0000-4000-8000-0000000000aa", source)
    .run();
  await env.DB.prepare("INSERT INTO account_favorite_games VALUES (?, 'shogi', 0)").bind(id).run();
  await env.DB.prepare("INSERT INTO appearance_choices VALUES (?, 'shogi', 'clear', 0)")
    .bind(id)
    .run();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO premium_customers VALUES (?, 'cus_deletion', 0)").bind(id),
    env.DB.prepare(
      "INSERT INTO premium_subscriptions (subscription_id, account_id, status, plan, current_period_start, current_period_end, cancel_at_period_end, updated_at) VALUES ('sub_deletion', ?, 'active', 'month', 0, 1000, 0, 0)",
    ).bind(id),
  ]);
  await env.DB.prepare("INSERT INTO account_suspensions VALUES (?, 'spam', 0, 1, 'admin')")
    .bind(id)
    .run();
  const stripe = fakeStripe();
  stripe.customers.set("cus_deletion", { id: "cus_deletion" });
  vi.stubGlobal("fetch", stripe.fetch);
  const stripeEnv = {
    ...env,
    STRIPE_SECRET_KEY: "sk_test_fake",
    STRIPE_WEBHOOK_SECRET: "whsec_fake",
    STRIPE_PRICE_MONTH: "price_month",
    STRIPE_PRICE_YEAR: "price_year",
  };
  const response = await (withEnv(stripeEnv, () => remove(cookie)) as Promise<Response>).finally(
    () => vi.unstubAllGlobals(),
  );
  expect(response.status).toBe(204);
  expect(stripe.customers.get("cus_deletion")).toEqual({ id: "cus_deletion", deleted: true });
  expect(response.headers.getSetCookie()).toEqual([
    "__Host-session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0; Secure",
    "__Host-guest-merge=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0; Secure",
  ]);

  const relatedTables = [
    "sessions",
    "account_identities",
    "profiles",
    "ratings",
    "feedback",
    "account_favorite_games",
    "appearance_choices",
    "premium_customers",
    "premium_subscriptions",
    "account_suspensions",
  ];
  const deletedRows = await env.DB.batch([
    env.DB.prepare("SELECT id FROM accounts WHERE id IN (?, ?)").bind(id, source),
    env.DB.prepare("SELECT * FROM account_merges WHERE target_account_id = ?").bind(id),
    ...relatedTables.map((table) =>
      env.DB.prepare(`SELECT * FROM ${table} WHERE account_id IN (?, ?)`).bind(id, source),
    ),
  ]);
  expect(
    await env.DB.prepare("SELECT account_id FROM handle_history WHERE handle = ?")
      .bind("former_player")
      .first("account_id"),
  ).toBe(id);
  expect(
    await env.DB.prepare("SELECT account_id FROM legacy_profile_ids WHERE public_profile_id = ?")
      .bind("00000000-0000-4000-8000-0000000000aa")
      .first("account_id"),
  ).toBe(source);
  expect(deletedRows.map(({ results }) => results.length)).toEqual(
    Array(relatedTables.length + 2).fill(0),
  );

  const [reports, matches, players, events, changes, feedback, markers] = await env.DB.batch([
    env.DB.prepare(`
      SELECT reporter_id, target_account_id, note FROM reports WHERE dedup_key = ?
      ORDER BY id
    `).bind(subject),
    env.DB.prepare("SELECT id FROM matches WHERE id = ?").bind(match),
    env.DB.prepare("SELECT account_id FROM match_players WHERE match_id = ? ORDER BY seat").bind(
      match,
    ),
    env.DB.prepare("SELECT events FROM match_events WHERE match_id = ?").bind(match),
    env.DB.prepare("SELECT account_id, rating_after FROM rating_changes WHERE match_id = ?").bind(
      match,
    ),
    env.DB.prepare("SELECT checked_by FROM feedback WHERE account_id = ?").bind(other),
    env.DB.prepare("SELECT account_id FROM deleted_accounts WHERE account_id IN (?, ?)").bind(
      id,
      source,
    ),
  ]);
  expect(reports!.results).toEqual([
    { reporter_id: other, target_account_id: id, note: "other note" },
    { reporter_id: id, target_account_id: other, note: null },
    { reporter_id: source, target_account_id: other, note: null },
  ]);
  expect(matches!.results).toEqual([{ id: match }]);
  expect(players!.results).toEqual([{ account_id: source }, { account_id: other }]);
  expect(events!.results).toEqual([{ events: "[]" }]);
  expect(changes!.results).toEqual([{ account_id: id, rating_after: 1510 }]);
  expect(feedback!.results).toEqual([{ checked_by: id }]);
  expect(markers!.results).toEqual(
    expect.arrayContaining([{ account_id: id }, { account_id: source }]),
  );
  expect(await loadPlayers(env.DB, [id, source])).toEqual(
    new Map(
      [id, source].map((accountId) => [
        accountId,
        {
          name: "退会したプレイヤー",
          avatar: { kind: "preset", id: autoAvatar(accountId) },
          handle: null,
          deleted: true,
        },
      ]),
    ),
  );
  expect(await loadOwnProfile(env.DB, source)).toEqual({
    name: "退会したプレイヤー",
    avatar: { kind: "preset", id: autoAvatar(source) },
    handle: null,
    nameSet: false,
  });
  expect(await findAdminUser(env.DB, source, "matches", "", Date.now())).toMatchObject({
    deleted: true,
    id: source,
    profile: { name: "退会したプレイヤー" },
  });
  expect(await findAdminUser(env.DB, other, "sent", "", 0)).toMatchObject({
    content: { rows: [{ targetName: "退会したプレイヤー" }] },
  });
  expect(await sessionFor(cookie)).toBeNull();
  expect((await remove(cookie)).status).toBe(401);
  expect((await login(subject)).accountId).not.toBe(id);
});

test("Origin、セッション、確認の文字を確かめ、別人の指定は管理者でも効かない", async () => {
  const target = await login("deletion-target");
  const body = { confirm: "退会する", accountId: target.accountId };
  expect((await remove("", body)).status).toBe(401);
  const guest = await createGuest(env.DB, new Request(url), Date.now());
  const administrator = await login("deletion-admin");
  for (const { accountId, cookie, admin } of [
    { accountId: guest.accountId, cookie: guest.setCookie.split(";")[0]! },
    { ...administrator, admin: administrator.accountId },
  ]) {
    expect((await remove(cookie, body, { admin, origin: "https://other.example" })).status).toBe(
      403,
    );
    expect((await remove(cookie, { ...body, confirm: "退会する " }, { admin })).status).toBe(400);
    expect(await sessionFor(cookie)).toMatchObject({ accountId, suspension: null });
    expect((await remove(cookie, body, { admin })).status).toBe(204);
    expect(await sessionFor(cookie)).toBeNull();
    expect(await sessionFor(target.cookie)).toMatchObject({
      accountId: target.accountId,
      suspension: null,
    });
  }
});

test.each([
  ["open_room_seats", false],
  ["open_room_seats", true],
  ["playing_seats", false],
  ["playing_seats", true],
  ["rated_entries", false],
  ["rated_entries", true],
] as const)("%s に席があると退会を断る（統合元: %s）", async (table, merged) => {
  const { id, source, cookie } = await fixture(`deletion-${table}-${merged}`);
  const sql =
    table === "open_room_seats"
      ? "INSERT INTO open_room_seats VALUES ('room', ?)"
      : table === "playing_seats"
        ? "INSERT INTO playing_seats VALUES (?, 'room', 'match', ?)"
        : "INSERT INTO rated_entries VALUES (?, 'reversi', 'room', ?)";
  // レート戦の印は、付けてから猶予の間はルームに聞かずに対局中とみなす（ADR 0043 決定 9）。
  const statement = env.DB.prepare(sql);
  await (
    table === "open_room_seats"
      ? statement.bind(merged ? source : id)
      : statement.bind(merged ? source : id, Date.now())
  ).run();
  const response = await remove(cookie);
  expect(response.status).toBe(409);
  expect(await response.json()).toEqual({ error: { code: "in_room" } });
  await expectIntact(id, source, cookie);
});

async function createRoom(roomId: string) {
  const room = env.GAME_ROOM.getByName(roomId);
  const created = await room.create({ name: "ルーム", roomId, gameId: "reversi", hostId: "host" });
  expect(created.ok).toBe(true);
  return room;
}

test("ルームが消えたか席のないレート戦の印は片付けてから退会し、席があれば断る", async () => {
  const { id, source, cookie } = await fixture("deletion-stale-entries");
  await createRoom("deletion-empty-room");
  const seated = env.GAME_ROOM.getByName("deletion-seated-room");
  expect(
    (
      await seated.createRated({
        roomId: "deletion-seated-room",
        gameId: "reversi",
        settings: reversi.defaultSettings,
        seats: [source, "opponent"].map((playerId) => ({
          kind: "human",
          playerId,
          rating: 1500,
          sigma: null,
          games: 0,
        })),
      })
    ).ok,
  ).toBe(true);
  await env.DB.batch([
    env.DB.prepare("INSERT INTO rated_entries VALUES (?, 'gomoku', 'deletion-gone-room', 0)").bind(
      id,
    ),
    env.DB.prepare("INSERT INTO rated_entries VALUES (?, 'shogi', 'deletion-empty-room', 0)").bind(
      id,
    ),
    env.DB.prepare(
      "INSERT INTO rated_entries VALUES (?, 'reversi', 'deletion-seated-room', 0)",
    ).bind(source),
  ]);

  const blocked = await remove(cookie);
  expect(blocked.status).toBe(409);
  await expectIntact(id, source, cookie);
  const { results } = await env.DB.prepare(
    "SELECT account_id, room_id FROM rated_entries WHERE account_id IN (?, ?)",
  )
    .bind(id, source)
    .all();
  expect(results).toEqual([{ account_id: source, room_id: "deletion-seated-room" }]);

  expect((await seated.leave({ playerId: source })).ok).toBe(true);
  expect((await remove(cookie)).status).toBe(204);
  expect(
    await env.DB.prepare("SELECT COUNT(*) AS count FROM rated_entries WHERE account_id IN (?, ?)")
      .bind(id, source)
      .first("count"),
  ).toBe(0);
});

async function expectIntact(id: string, source: string, cookie: string) {
  expect(await sessionFor(cookie)).toMatchObject({ accountId: id, suspension: null });
  const counts = await env.DB.batch<{ count: number }>([
    env.DB.prepare("SELECT COUNT(*) AS count FROM accounts WHERE id IN (?, ?)").bind(id, source),
    ...[
      "sessions",
      "account_identities",
      "profiles",
      "ratings",
      "feedback",
      "deleted_accounts",
    ].map((table) =>
      env.DB.prepare(`SELECT COUNT(*) AS count FROM ${table} WHERE account_id IN (?, ?)`).bind(
        id,
        source,
      ),
    ),
    env.DB.prepare(
      "SELECT COUNT(*) AS count FROM reports WHERE reporter_id IN (?, ?) AND note IS NOT NULL",
    ).bind(id, source),
    env.DB.prepare("SELECT COUNT(*) AS count FROM account_merges WHERE target_account_id = ?").bind(
      id,
    ),
  ]);
  expect(counts.map(({ results }) => results[0]?.count)).toEqual([2, 2, 1, 2, 1, 2, 0, 2, 1]);
}

test("batch の後半の失敗で、退会の印と途中の変更をまとめて取り消す", async () => {
  const { id, source, cookie } = await fixture("deletion-rollback");
  await env.DB.prepare(`
    CREATE TRIGGER reject_account_deletion BEFORE DELETE ON account_merges
    BEGIN SELECT RAISE(ABORT, 'test deletion failure'); END
  `).run();
  try {
    await expect(remove(cookie)).rejects.toThrow("test deletion failure");
    await expectIntact(id, source, cookie);
  } finally {
    await env.DB.prepare("DROP TRIGGER reject_account_deletion").run();
  }
});

test("退会しても旧版の大会と結果を残す", async () => {
  const { accountId, cookie } = await login("tournament-deletion");
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO legacy_tournaments (id, name, game_id, starts_at, ends_at, finalized_at) VALUES ('legacy-cup', '旧版大会', 'four-shogi', NULL, NULL, 1)",
    ),
    env.DB.prepare("INSERT INTO legacy_tournament_results VALUES ('legacy-cup', ?, 1, 36, 3)").bind(
      accountId,
    ),
  ]);

  expect((await remove(cookie)).status).toBe(204);
  expect(
    await env.DB.prepare("SELECT * FROM legacy_tournament_results WHERE account_id = ?")
      .bind(accountId)
      .first(),
  ).toMatchObject({ account_id: accountId, rank: 1, points_units: 36, games: 3 });
  expect(
    await env.DB.prepare("SELECT id FROM legacy_tournaments WHERE id = 'legacy-cup'").first("id"),
  ).toBe("legacy-cup");
});

test("退会で本人と統合元の掲示板の本文と題を消し、最後の返信の時刻に戻す", async () => {
  const { id, source, other, match, cookie } = await fixture("board-deletion");
  const publicId = "0000000001";
  await env.DB.batch([
    env.DB.prepare("UPDATE matches SET public_id = ? WHERE id = ?").bind(publicId, match),
    env.DB.prepare("INSERT INTO board_posting_bans VALUES (?, NULL, 'admin', 0)").bind(id),
    env.DB.prepare(`
      INSERT INTO reports (id, reporter_id, target_kind, target_id, target_account_id,
        snapshot, reason, note, dedup_key, created_at)
      VALUES ('board-sent', ?1, 'board_post', 'p5', ?2, '{}', 'spam', '送ったメモ', 'board_post:p5', 0),
        ('board-received', ?2, 'board_post', 'p1', ?1, '{}', 'spam', '受けたメモ', 'board_post:p1', 0)
    `).bind(id, other),
    env.DB.prepare(`
      INSERT INTO board_topics
        (id, kind, title, author_account_id, request_id, created_at, listed_at, sort_at, live_posts,
         game_id, match_public_id, match_step)
      VALUES (1, 'match', '本人の題', ?1, 't1', 10, 10, 40, 3, 'reversi', ?4, 0),
        (2, 'free', '統合元の題', ?2, 't2', 11, 11, 11, 1, NULL, NULL, NULL),
        (3, 'free', '他の人の題', ?3, 't3', 12, 12, 50, 2, NULL, NULL, NULL)
    `).bind(id, source, other, publicId),
    env.DB.prepare(`
      INSERT INTO board_posts (id, topic_id, seq, author_account_id, request_id, body, created_at)
      VALUES ('p1', 1, 1, ?1, 't1', '本人の本文', 10),
        ('p2', 1, 2, ?3, 'r2', '残る返信', 30),
        ('p3', 1, 3, ?2, 'r3', '統合元の返信', 40),
        ('p4', 2, 1, ?2, 't2', '統合元の本文', 11),
        ('p5', 3, 1, ?3, 't3', '残る本文', 12),
        ('p6', 3, 2, ?1, 'r6', '本人の返信', 50)
    `).bind(id, source, other),
  ]);
  expect((await remove(cookie)).status).toBe(204);
  const deletedAt = await env.DB.prepare(
    "SELECT deleted_at FROM deleted_accounts WHERE account_id = ?",
  )
    .bind(id)
    .first<number>("deleted_at");
  expect(deletedAt).toBeGreaterThan(0);

  const posts = await env.DB.prepare(
    "SELECT id, body, deleted_at, deleted_by FROM board_posts ORDER BY id",
  ).all();
  expect(
    await env.DB.prepare("SELECT 1 FROM board_posting_bans WHERE account_id = ?").bind(id).first(),
  ).toBeNull();
  const reports = await env.DB.prepare(
    "SELECT id, note FROM reports WHERE target_kind = 'board_post' ORDER BY id",
  ).all();
  expect(reports.results).toEqual([
    { id: "board-received", note: "受けたメモ" },
    { id: "board-sent", note: null },
  ]);
  const erased = { body: "", deleted_at: deletedAt, deleted_by: "account_deleted" };
  expect(posts.results).toEqual([
    { id: "p1", ...erased },
    { id: "p2", body: "残る返信", deleted_at: null, deleted_by: null },
    { id: "p3", ...erased },
    { id: "p4", ...erased },
    { id: "p5", body: "残る本文", deleted_at: null, deleted_by: null },
    { id: "p6", ...erased },
  ]);
  const topics = await env.DB.prepare(
    "SELECT id, title, deleted_at, live_posts, sort_at FROM board_topics ORDER BY id",
  ).all();
  expect(topics.results).toEqual([
    { id: 1, title: null, deleted_at: deletedAt, live_posts: 1, sort_at: 30 },
    { id: 2, title: null, deleted_at: deletedAt, live_posts: 0, sort_at: 11 },
    { id: 3, title: "他の人の題", deleted_at: null, live_posts: 1, sort_at: 12 },
  ]);
  const boardUrl = new URL("/api/board/topics?game=reversi", url);
  const deps = { db: env.DB, now: Date.now, newId: () => crypto.randomUUID() };
  const listing = await listTopicsResponse(boardUrl, null, deps);
  expect(await listing.json()).toMatchObject({
    topics: [
      {
        number: 1,
        kind: "match",
        deleted: true,
        title: null,
        author: null,
        match: null,
        replies: 1,
      },
    ],
  });

  const replacement = await login("board-replacement");
  const request = new Request(boardUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      requestId: crypto.randomUUID(),
      kind: "match",
      title: "新しい話題",
      body: "本文",
      match: { publicId, step: 1 },
    }),
  });
  const created = await createTopicResponse(
    request,
    boardUrl,
    await sessionFor(replacement.cookie),
    deps,
  );
  expect(created.status).toBe(201);
  expect(
    await env.DB.prepare(`
    SELECT id, title, match_step FROM board_topics
    WHERE match_public_id = ? AND deleted_at IS NULL
  `)
      .bind(publicId)
      .first(),
  ).toEqual({ id: 4, title: "新しい話題", match_step: 1 });
});

test("内部 ID を持つ列は退会時の扱いを決めた一覧に載っている", async () => {
  const { results } = await env.DB.prepare(`
    SELECT tables.name || '.' || columns.name AS field
    FROM sqlite_master AS tables JOIN pragma_table_info(tables.name) AS columns
    WHERE tables.type = 'table' AND (
      columns.name LIKE '%account_id%' OR columns.name IN (
        'reporter_id', 'admin_id', 'checked_by', 'host_id', 'player_id', 'target_id', 'updated_by'
      )
      OR (tables.name = 'accounts' AND columns.name = 'id')
      OR (tables.name = 'open_rooms' AND columns.name = 'seats')
      OR (tables.name = 'reports' AND columns.name = 'snapshot')
    )
    ORDER BY field
  `).all<{ field: string }>();
  expect(results.map(({ field }) => field)).toEqual([
    "account_favorite_games.account_id", // アカウントの削除で連鎖して消す。
    "account_identities.account_id",
    "account_merges.source_account_id",
    "account_merges.target_account_id",
    "account_suspensions.account_id", // アカウントの削除で連鎖して消す。
    "account_suspensions.admin_id", // 操作した管理者の ID は期限まで残す。
    "accounts.id",
    "announcements.updated_by",
    "appearance_choices.account_id", // アカウントの削除で連鎖して消す。
    "avatar_images.account_id",
    "board_posting_bans.account_id", // アカウントの削除で連鎖して消す。
    "board_posting_bans.admin_id", // 管理者の記録。
    "board_posts.author_account_id", // 本文を消し、書き込みの行は残す。
    "board_settings.updated_by", // 管理者の記録。
    "board_topics.author_account_id", // 題を消し、話題の行は残す。
    "cover_images.account_id",
    "deleted_accounts.account_id",
    "feedback.account_id",
    "feedback.checked_by",
    "handle_history.account_id", // 予約を残す。
    "image_switch.updated_by",
    "legacy_profile_ids.account_id", // 旧 URL でも退会したことを出す。
    "legacy_record_accounts.account_id", // accounts の削除で連鎖する。
    "legacy_tournament_results.account_id", // 退会しても残す（ADR 0208 決定 4）。
    "match_players.account_id",
    "match_tallies.account_id", // アカウントの削除で連鎖して消す。
    "moderation_actions.admin_id",
    "moderation_actions.target_id",
    "notification_state.account_id", // アカウントの削除で連鎖して消す。
    "notifications.account_id", // 同上。
    "open_room_seats.account_id",
    "open_rooms.host_id",
    "open_rooms.seats",
    "playing_seats.account_id", // 古い印を片付け、生きている席があれば退会を断る。
    "premium_customers.account_id", // アカウントの削除で連鎖して消す。
    "premium_subscriptions.account_id", // アカウントの削除で連鎖して消す。
    "profiles.account_id",
    "rated_entries.account_id",
    "rating_changes.account_id",
    "ratings.account_id",
    "reports.reporter_id",
    "reports.snapshot",
    "reports.target_account_id",
    "reports.target_id",
    "sessions.account_id",
    "tournament_points.account_id", // 退会しても残す（ADR 0172 決定 10）。
    "tournament_results.account_id", // 退会しても残す（ADR 0208 決定 4）。
  ]);
});

test("退会しても本人と統合元の大会の点を残す", async () => {
  const { id, source, cookie } = await fixture("deletion-tournament");
  await env.DB.prepare(`
    INSERT INTO tournament_points (match_id, account_id, tournament_id, rank, units, knockouts)
    VALUES ('tournament-match', ?, 'tournament', 1, 60, 3),
           ('tournament-match', ?, 'tournament', 4, 0, 0)
  `)
    .bind(id, source)
    .run();
  expect((await remove(cookie)).status).toBe(204);
  const { results } = await env.DB.prepare(`
    SELECT account_id, rank, units, knockouts FROM tournament_points
    WHERE match_id = 'tournament-match' ORDER BY rank
  `).all();
  expect(results).toEqual([
    { account_id: id, rank: 1, units: 60, knockouts: 3 },
    { account_id: source, rank: 4, units: 0, knockouts: 0 },
  ]);
});

test("記録だけのアカウントの行は、アカウントがなければ書けず、削除すると連鎖して消える", async () => {
  const id = "deletion-legacy-record-only";
  const insert = env.DB.prepare("INSERT INTO legacy_record_accounts VALUES (?, ?)").bind(
    id,
    "四つ葉",
  );
  await expect(insert.run()).rejects.toThrow("FOREIGN KEY constraint failed");
  await env.DB.prepare("INSERT INTO accounts VALUES (?, 0)").bind(id).run();
  await insert.run();
  await env.DB.prepare("DELETE FROM accounts WHERE id = ?").bind(id).run();
  expect(
    await env.DB.prepare("SELECT * FROM legacy_record_accounts WHERE account_id = ?")
      .bind(id)
      .first(),
  ).toBeNull();
});

test("退会の batch で本人と統合元の画像を退役させ、R2 と D1 から消す", async () => {
  const { id, source, cookie } = await fixture("deletion-images");
  const otherImages = imageKinds.flatMap((kind) =>
    [id, source].map((owner) => ({
      kind,
      owner,
      imageId: crypto.randomUUID(),
      format: kind.formats[1],
    })),
  );
  const jpegId = crypto.randomUUID();
  const images = [
    ...otherImages.map((image) => ({
      ...image,
      key: imageKey(image.kind, image.imageId, image.format),
    })),
    {
      kind: avatarKind,
      owner: source,
      imageId: jpegId,
      format: "jpeg",
      key: `avatars/${jpegId}.jpg`,
    },
  ];
  for (const { kind, owner, imageId, format, key } of images) {
    await env.DB.prepare(
      `INSERT INTO ${kind.table} (id, account_id, format, state, created_at, retired_at) VALUES (?, ?, ?, 'pending', 0, NULL)`,
    )
      .bind(imageId, owner, format)
      .run();
    await env.IMAGE_BUCKET.put(key, "image");
  }
  const bucket = env.IMAGE_BUCKET;
  const states: { state: string; retired_at: number | null }[] = [];
  const deletion = vi.fn<(keys: string[]) => Promise<void>>(async (keys) => {
    const kind = imageKinds.find(({ prefix }) => keys[0]?.startsWith(`${prefix}/`))!;
    const rows = await env.DB.prepare(`SELECT state, retired_at FROM ${kind.table}`).all<
      (typeof states)[number]
    >();
    states.push(...rows.results);
    await bucket.delete(keys);
  });
  const response = await (withEnv({ ...env, IMAGE_BUCKET: { delete: deletion } }, () =>
    remove(cookie),
  ) as Promise<Response>);
  expect(response.status).toBe(204);
  await vi.waitFor(async () => {
    for (const kind of imageKinds) {
      expect(await env.DB.prepare(`SELECT id FROM ${kind.table}`).first()).toBeNull();
    }
  });
  expect(deletion).toHaveBeenCalledTimes(2);
  expect(deletion.mock.calls.flatMap(([keys]) => keys).toSorted()).toEqual(
    images.map(({ key }) => key).toSorted(),
  );
  expect(states).toEqual(
    Array.from({ length: images.length }, () => ({
      state: "retired",
      retired_at: expect.any(Number),
    })),
  );
  for (const { key } of images) {
    expect(await bucket.head(key)).toBeNull();
  }
});

test("所在が分からない古い対局中の印は片付けてから退会する", async () => {
  const { source, cookie } = await fixture("deletion-stale-playing");
  await env.DB.prepare("INSERT INTO playing_seats VALUES (?, 'missing-playing-room', 'match', 0)")
    .bind(source)
    .run();
  expect((await remove(cookie)).status).toBe(204);
  expect(
    await env.DB.prepare("SELECT 1 FROM playing_seats WHERE account_id = ?").bind(source).first(),
  ).toBeNull();
});
