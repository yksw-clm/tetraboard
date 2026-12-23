import type { StoredChatMessage, RoomResult } from "@tetraboard/realtime-api";
import { env } from "cloudflare:workers";
import { expect, test } from "vitest";
import { reportResponse } from "./http";

const reporterId = "viewer";
const session = { accountId: reporterId, tokenHash: "test-session", suspension: null };
const roomId = "0000000001";
const anotherRoomId = "0000000002";
const name = "待ち合わせ";
const gameId = "four-reversi";
const hour = 3_600_000;

const roomName = (id = roomId) => ({ kind: "room_name", roomId: id });
const account = (accountId: string, id = roomId) => ({ kind: "account", roomId: id, accountId });

function post(body: unknown) {
  return new Request("https://example.com/api/reports", {
    method: "POST",
    headers: { "Content-Type": "application/json", "CF-Connecting-IP": "192.0.2.1" },
    body: JSON.stringify(body),
  });
}

function deps(prefix = "report") {
  let id = 0;
  const limiter = {
    keys: [] as string[],
    success: true,
    async limit({ key }: { key: string }) {
      limiter.keys.push(key);
      return { success: limiter.success };
    },
  };
  return {
    db: env.DB,
    rooms: env.GAME_ROOM,
    limiter,
    now: () => 2 * hour,
    newId: () => `${prefix}-${++id}`,
  };
}

async function expectResponse(response: Response, status: number, code?: string) {
  expect(response.status).toBe(status);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(await response.json()).toEqual(code ? { error: { code } } : { status: "accepted" });
}

test("体とセッションを対象より先に確かめる", async () => {
  for (const body of [
    [],
    { target: null, reason: "other" },
    { target: roomName("invalid"), reason: "other" },
    { target: { kind: "unknown", roomId }, reason: "other" },
    { target: { kind: "account", roomId }, reason: "other" },
    { target: roomName(), reason: "harassment" },
    { target: roomName(), reason: "spam", note: null },
    { target: roomName(), reason: "spam", note: "a".repeat(201) },
  ]) {
    await expectResponse(await reportResponse(post(body), null, deps()), 400, "invalid_request");
  }
  const malformed = new Request("https://example.com/api/reports", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{",
  });
  const malformedResponse = await reportResponse(malformed, null, deps());
  expect(malformedResponse.status).toBe(400);
  expect(await malformedResponse.json()).toEqual({ error: { code: "invalid_request" } });
  await expectResponse(
    await reportResponse(post({ target: roomName(), reason: "other" }), null, deps()),
    401,
    "unauthenticated",
  );
});

test("観戦者がルーム名と着席者を通報でき、重複を除いて 1 時間に 5 件まで保存する", async () => {
  const options = deps();
  await env.DB.prepare("INSERT INTO accounts VALUES (?, 0)").bind(reporterId).run();
  const send = (target: object, reason = "other", note?: string) =>
    reportResponse(post({ target, reason, note }), session, options);
  await expectResponse(await send(roomName("0000000999")), 404, "target_not_found");
  await expectResponse(await send(account(reporterId)), 400, "cannot_report_self");

  for (const id of [roomId, anotherRoomId]) {
    const room = env.GAME_ROOM.getByName(id);
    expect((await room.create({ roomId: id, name, gameId, hostId: "player0" })).ok).toBe(true);
    const count = id === roomId ? 4 : 1;
    for (let seat = 0; seat < count; seat++) {
      expect((await room.join({ playerId: `player${seat}`, seat })).ok).toBe(true);
    }
  }
  await expectResponse(await send(account("absent")), 404, "target_not_found");
  await expectResponse(await send(roomName(), "spam", " 前\r\n後 "), 201);
  await expectResponse(await send(roomName(), "other"), 200);
  await expectResponse(await send(account("player0"), "harassment"), 201);

  const { results } = await env.DB.prepare("SELECT * FROM reports ORDER BY id").all();
  const common = {
    reporter_id: reporterId,
    room_id: roomId,
    game_id: gameId,
    status: "open",
    action_id: null,
    avatar_image: null,
    cover_image: null,
    handled_at: null,
    created_at: 2 * hour,
  };
  expect(results).toEqual([
    {
      ...common,
      id: "report-1",
      target_kind: "room_name",
      target_id: roomId,
      target_account_id: null,
      snapshot: JSON.stringify({ name, gameId, status: "waiting", hostId: "player0" }),
      reason: "spam",
      note: "前\n後",
      dedup_key: `room_name:${roomId}`,
    },
    {
      ...common,
      id: "report-3",
      target_kind: "account",
      target_id: "player0",
      target_account_id: "player0",
      snapshot: JSON.stringify({
        name: "ゲストyer0",
        avatarImage: null,
        message: null,
        seat: 0,
        roomName: name,
        gameId,
        status: "waiting",
      }),
      reason: "harassment",
      note: null,
      dedup_key: `account:${roomId}:player0:ゲストyer0:`,
    },
  ]);
  for (const id of ["player1", "player2"]) {
    await expectResponse(await send(account(id)), 201);
  }
  const pending = await Promise.all([send(account("player3")), send(roomName(anotherRoomId))]);
  pending.sort((a, b) => a.status - b.status);
  const [accepted, limited] = pending;
  await expectResponse(accepted!, 201);
  expect(limited!.headers.get("Retry-After")).toBe("3600");
  await expectResponse(limited!, 429, "report_limit");
  await expectResponse(await send(roomName()), 200);
  expect(await env.DB.prepare("SELECT COUNT(*) AS count FROM reports").first("count")).toBe(5);

  options.now = () => 3 * hour;
  await expectResponse(await send(account("player0", anotherRoomId)), 201);
  await env.DB.prepare("DELETE FROM accounts WHERE id = ?").bind(reporterId).run();
  await expectResponse(await send(roomName()), 401, "unauthenticated");
});

test("接続元ごとの上限を超えたら、ルームを読まずに 429 を返す", async () => {
  const options = deps();
  options.limiter.success = false;
  const response = await reportResponse(
    post({ target: roomName("0000000998"), reason: "other" }),
    session,
    options,
  );
  expect(response.headers.get("Retry-After")).toBe("60");
  // ルームがなくても 404 にならないので、ルームより先に確かめている。
  await expectResponse(response, 429, "report_limit");
  expect(options.limiter.keys).toEqual(["report:192.0.2.1"]);
});

test("発言の写しを保存し、重複、自分の発言、消えた発言を見分ける", async () => {
  const options = deps("chat-report");
  const chatSession = { accountId: "chat-viewer", tokenHash: "test-session", suspension: null };
  await env.DB.prepare("INSERT INTO accounts VALUES (?, 0)").bind(chatSession.accountId).run();
  const chatRoomId = "0000000003";
  const room = env.GAME_ROOM.getByName(chatRoomId);
  expect((await room.create({ roomId: chatRoomId, name, gameId, hostId: "player0" })).ok).toBe(
    true,
  );
  const message: StoredChatMessage = {
    id: "message",
    playerId: "player0",
    seat: 0,
    kind: "text",
    text: "保存する本文",
    sentAt: 123,
    hiddenAt: 456,
  };
  const send = (messageId: string) =>
    reportResponse(
      post({
        target: { kind: "chat_message", roomId: chatRoomId, messageId, text: "画面で変えた本文" },
        reason: "harassment",
      }),
      chatSession,
      {
        ...options,
        rooms: {
          getByName: () => ({
            snapshot: (input) => room.snapshot(input),
            async chatMessage({ messageId: requestedId }): Promise<RoomResult<StoredChatMessage>> {
              if (requestedId === message.id) return { ok: true, value: message };
              if (requestedId === "own")
                return {
                  ok: true,
                  value: { ...message, id: "own", playerId: chatSession.accountId },
                };
              return { ok: false, error: { code: "chat_message_not_found" } };
            },
          }),
        },
      },
    );
  await expectResponse(await send(message.id), 201);
  await expectResponse(await send(message.id), 200);
  await expectResponse(await send("own"), 400, "cannot_report_self");
  await expectResponse(await send("absent"), 404, "target_not_found");
  const { results } = await env.DB.prepare(
    "SELECT target_account_id, snapshot, dedup_key FROM reports WHERE target_kind = 'chat_message'",
  ).all();
  expect(results).toEqual([
    {
      target_account_id: message.playerId,
      dedup_key: "chat_message:" + chatRoomId + ":" + message.id,
      snapshot: JSON.stringify({
        name: "ゲストyer0",
        messageId: message.id,
        playerId: message.playerId,
        seat: 0,
        kind: "text",
        text: message.text,
        sentAt: 123,
        roomName: name,
        gameId,
        status: "waiting",
      }),
    },
  ]);
  expect(options.limiter.keys).toHaveLength(4);
});

test("名前が変わった着席者は別の名前の通報として保存する", async () => {
  const id = "0000000066";
  const player = "reported-profile";
  const room = env.GAME_ROOM.getByName(id);
  expect((await room.create({ roomId: id, name, gameId, hostId: player })).ok).toBe(true);
  expect((await room.join({ playerId: player, seat: 0 })).ok).toBe(true);
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts VALUES (?, 0)").bind(player),
    env.DB.prepare("INSERT INTO accounts VALUES ('changed-profile-reporter', 0)"),
    env.DB.prepare(
      "INSERT INTO profiles (account_id, display_name, updated_at) VALUES (?, '前の名前', 0)",
    ).bind(player),
  ]);
  const options = deps("changed-profile");
  const send = () =>
    reportResponse(
      post({ target: account(player, id), reason: "other" }),
      { accountId: "changed-profile-reporter", tokenHash: "test-session", suspension: null },
      options,
    );
  await expectResponse(await send(), 201);
  await expectResponse(await send(), 200);
  await env.DB.prepare("UPDATE profiles SET display_name = '次の名前' WHERE account_id = ?")
    .bind(player)
    .run();
  await expectResponse(await send(), 201);
  const { results } = await env.DB.prepare(
    "SELECT json_extract(snapshot, '$.name') AS name, dedup_key FROM reports WHERE room_id = ? ORDER BY id",
  )
    .bind(id)
    .all();
  expect(results).toEqual([
    { name: "前の名前", dedup_key: `account:${id}:${player}:前の名前:` },
    { name: "次の名前", dedup_key: `account:${id}:${player}:次の名前:` },
  ]);
});

test("統合先の画像を通報の写しと重複の鍵に残し、隠した画像は残さない", async () => {
  const id = "0000000067";
  const player = "reported-avatar";
  const sender = "avatar-report-sender";
  const merged = "reported-avatar-member";
  const room = env.GAME_ROOM.getByName(id);
  expect((await room.create({ roomId: id, name, gameId, hostId: player })).ok).toBe(true);
  expect((await room.join({ playerId: player, seat: 0 })).ok).toBe(true);
  const [first, second] = [crypto.randomUUID(), crypto.randomUUID()];
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts VALUES (?, 0), (?, 0)").bind(sender, merged),
    env.DB.prepare("INSERT INTO account_merges VALUES (?, ?, 0)").bind(player, merged),
    env.DB.prepare(
      "INSERT INTO avatar_images (id, account_id, format, state, created_at, retired_at) VALUES (?1, ?3, 'png', 'active', 0, NULL), (?2, ?3, 'png', 'active', 0, NULL)",
    ).bind(first, second, merged),
    env.DB.prepare(
      "INSERT INTO profiles (account_id, display_name, avatar_image, updated_at) VALUES (?, 'すずめ', ?, 0)",
    ).bind(merged, first),
  ]);
  const options = deps("reported-avatar");
  const send = () =>
    reportResponse(
      post({ target: account(player, id), reason: "inappropriate_avatar" }),
      { accountId: sender, tokenHash: "test-session", suspension: null },
      options,
    );
  await expectResponse(await send(), 201);
  await env.DB.prepare("UPDATE profiles SET avatar_image = ? WHERE account_id = ?")
    .bind(second, merged)
    .run();
  await expectResponse(await send(), 201);
  await expectResponse(await send(), 200);
  await env.DB.prepare("INSERT INTO image_switch VALUES (1, 'hidden', 'admin', 0)").run();
  await expectResponse(await send(), 201);
  const { results } = await env.DB.prepare(`
    SELECT avatar_image, json_extract(snapshot, '$.avatarImage') AS snapshot_image, dedup_key, reason
    FROM reports WHERE target_id = ? ORDER BY id
  `)
    .bind(player)
    .all();
  expect(results).toEqual(
    [first, second, null].map((image) => ({
      avatar_image: image,
      snapshot_image: image,
      dedup_key: `account:${id}:${player}:すずめ:${image ?? ""}`,
      reason: "inappropriate_avatar",
    })),
  );
});

test("表示中のカバー画像を通報に写し、画像ごとに重複を除く", async () => {
  const player = "reported-cover";
  const sender = "cover-report-sender";
  const id = "0000000068";
  const options = deps("cover");
  const room = env.GAME_ROOM.getByName(id);
  expect((await room.create({ roomId: id, name, gameId, hostId: player })).ok).toBe(true);
  expect((await room.join({ playerId: player, seat: 0 })).ok).toBe(true);
  const [first, second] = [crypto.randomUUID(), crypto.randomUUID()];
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO image_switch VALUES (1, 'open', 'admin', 0) ON CONFLICT(id) DO UPDATE SET state = excluded.state",
    ),
    env.DB.prepare("INSERT INTO accounts VALUES (?, 0), (?, 0)").bind(sender, player),
    env.DB.prepare(`
      INSERT INTO premium_subscriptions (subscription_id, account_id, status, plan,
        current_period_start, current_period_end, cancel_at_period_end, updated_at)
      VALUES (?1, ?1, 'active', 'month', 0, ?2, 0, 0)
    `).bind(player, options.now() + 1),
    env.DB.prepare(
      "INSERT INTO cover_images VALUES (?1, ?3, 'webp', 'active', 0, NULL), (?2, ?3, 'jpeg', 'active', 0, NULL)",
    ).bind(first, second, player),
    env.DB.prepare("INSERT INTO profiles (account_id, updated_at) VALUES (?, 0)").bind(player),
  ]);
  const send = (reason = "inappropriate_cover") =>
    reportResponse(
      post({ target: account(player, id), reason }),
      { accountId: sender, tokenHash: "test-session", suspension: null },
      options,
    );
  const choose = (image: string) =>
    env.DB.prepare("UPDATE profiles SET cover_image = ? WHERE account_id = ?")
      .bind(image, player)
      .run();
  await expectResponse(await send(), 404, "target_not_found");
  await choose(first);
  await expectResponse(await send("other"), 201);
  await expectResponse(await send(), 201);
  await expectResponse(await send(), 200);
  await choose(second);
  await expectResponse(await send(), 201);
  await expectResponse(await send("other"), 200);
  await env.DB.prepare("UPDATE image_switch SET state = 'hidden' WHERE id = 1").run();
  await expectResponse(await send(), 404, "target_not_found");
  const { results } = await env.DB.prepare(
    "SELECT reason, cover_image FROM reports WHERE target_id = ? ORDER BY id",
  )
    .bind(player)
    .all();
  expect(results).toEqual([
    { reason: "other", cover_image: first },
    { reason: "inappropriate_cover", cover_image: first },
    { reason: "inappropriate_cover", cover_image: second },
  ]);
});

test("書き込みの通報は確認の順番を守り、写しと重複を記録する", async () => {
  const author = "board-writer";
  const boardReporterId = "board-reporter";
  const boardSession = { ...session, accountId: boardReporterId };
  const options = deps("board-report");
  const postIds = Array.from({ length: 8 }, () => crypto.randomUUID());
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts VALUES (?1, 0), (?2, 0)").bind(boardReporterId, author),
    env.DB.prepare(
      "INSERT INTO profiles (account_id, display_name, updated_at) VALUES (?, '書いた人', 0)",
    ).bind(author),
    env.DB.prepare(`
      INSERT INTO board_topics (id, kind, game_id, title, author_account_id, request_id, created_at, listed_at, sort_at, live_posts)
      VALUES (1, 'free', 'reversi', '題', ?1, 'topic', 10, 10, 20, 8)
    `).bind(author),
    ...postIds.map((id, index) =>
      env.DB.prepare(`
      INSERT INTO board_posts (id, topic_id, seq, author_account_id, request_id, body, created_at)
      VALUES (?1, 1, ?2, ?3, ?1, '本文' || char(10) || '次の行', 10 + ?2)
    `).bind(id, index + 1, index === 6 ? boardReporterId : author),
    ),
  ]);
  const payload = (postId: string = postIds[0]!, reason = "spam") => ({
    target: { kind: "board_post", postId },
    reason,
  });
  const send = (body = payload()) => reportResponse(post(body), boardSession, options);
  const suspended = { ...boardSession, suspension: { reason: "spam", endsAt: null } } as const;
  await expectResponse(
    await reportResponse(post(payload("invalid")), suspended, options),
    403,
    "account_suspended",
  );
  await expectResponse(await send(payload("invalid")), 400, "invalid_request");
  await expectResponse(
    await send(payload(postIds[0], "inappropriate_name")),
    400,
    "invalid_request",
  );
  await expectResponse(
    await reportResponse(post(payload()), null, options),
    401,
    "unauthenticated",
  );
  expect(options.limiter.keys).toEqual([]);
  options.limiter.success = false;
  await expectResponse(await send(payload(crypto.randomUUID())), 429, "report_limit");
  options.limiter.success = true;
  await expectResponse(await send(payload(crypto.randomUUID())), 403, "login_required");
  await env.DB.batch([
    env.DB.prepare("INSERT INTO account_identities VALUES ('google', ?1, ?1, 0)").bind(
      boardReporterId,
    ),
    env.DB.prepare("INSERT INTO board_posting_bans VALUES (?, NULL, 'admin', 0)").bind(
      boardReporterId,
    ),
    env.DB.prepare("INSERT INTO board_settings VALUES (1, 'closed', 'admin', 0)"),
  ]);
  await expectResponse(await send(payload(crypto.randomUUID())), 404, "target_not_found");
  await expectResponse(await send(payload(postIds[6])), 400, "cannot_report_self");
  await expectResponse(await send(), 201);
  const first = await env.DB.prepare("SELECT * FROM reports WHERE target_id = ?")
    .bind(postIds[0])
    .first<{ snapshot: string }>();
  expect(first).toMatchObject({
    game_id: "reversi",
    room_id: null,
    target_id: postIds[0],
    target_account_id: author,
    dedup_key: `board_post:${postIds[0]}`,
  });
  expect(JSON.parse(first!.snapshot)).toEqual({
    name: "書いた人",
    body: "本文\n次の行",
    createdAt: 11,
    topicId: 1,
    topicKind: "free",
    seq: 1,
    title: "題",
  });
  await env.DB.batch([
    env.DB.prepare(
      "UPDATE board_posts SET deleted_at = 30, deleted_by = 'author', body = '' WHERE id = ?",
    ).bind(postIds[0]),
    env.DB.prepare(
      "UPDATE board_topics SET deleted_at = 30, title = NULL, live_posts = 7 WHERE id = 1",
    ),
  ]);
  await expectResponse(await send(), 404, "target_not_found");
  for (const id of postIds.slice(1, 5)) await expectResponse(await send(payload(id)), 201);
  await expectResponse(await send(payload(postIds[1])), 200);
  await expectResponse(await send(payload(postIds[5])), 429, "report_limit");
  const reply = await env.DB.prepare("SELECT snapshot FROM reports WHERE target_id = ?")
    .bind(postIds[1])
    .first<string>("snapshot");
  expect(JSON.parse(reply!)).toMatchObject({ seq: 2, title: null });
});

test("公開ページの通報はログインを求め、統合先の写しを残す", async () => {
  const sender = "page-sender";
  const player = "page-player";
  const alias = "page-alias";
  const guest = "page-guest";
  const retired = "page-retired";
  const record = "page-record";
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts VALUES (?, 0), (?, 0), (?, 0), (?, 0)").bind(
      sender,
      player,
      guest,
      record,
    ),
    env.DB.prepare(
      "INSERT INTO account_identities VALUES ('google', 'page-sender', ?, 0), ('google', 'page-player', ?, 0)",
    ).bind(sender, player),
    env.DB.prepare("INSERT INTO account_merges VALUES (?, ?, 0)").bind(alias, player),
    env.DB.prepare("INSERT INTO deleted_accounts VALUES (?, 0)").bind(retired),
    env.DB.prepare(
      "INSERT INTO legacy_record_accounts (account_id, display_name) VALUES (?, '記録')",
    ).bind(record),
    env.DB.prepare(
      "INSERT INTO profiles (account_id, display_name, message, updated_at) VALUES (?, 'すずめ', '対局募集中', 0), (?, 'つばめ', 'ゲストの値', 0)",
    ).bind(player, guest),
  ]);
  const options = deps("page");
  const send = (accountId: string, reason = "other", from: string | null = sender) =>
    reportResponse(
      post({ target: { kind: "account", accountId }, reason }),
      from === null ? null : { ...session, accountId: from },
      options,
    );
  await expectResponse(await send(alias, "other", null), 401, "unauthenticated");
  await expectResponse(await send(alias, "other", guest), 403, "login_required");
  await expectResponse(await send(alias, "other", player), 400, "cannot_report_self");
  await expectResponse(await send(alias, "harassment"), 400, "invalid_request");
  for (const unknown of [retired, record, "page-missing"]) {
    await expectResponse(await send(unknown), 404, "target_not_found");
  }
  await expectResponse(await send(guest, "inappropriate_message"), 404, "target_not_found");
  await expectResponse(await send(alias, "inappropriate_cover"), 404, "target_not_found");
  await expectResponse(await send(alias, "inappropriate_avatar"), 201);
  await expectResponse(await send(alias, "inappropriate_message"), 201);
  await expectResponse(await send(player, "inappropriate_message"), 200);
  const { results } = await env.DB.prepare(
    "SELECT target_id, target_account_id, room_id, game_id, dedup_key, snapshot FROM reports WHERE target_id = ? ORDER BY id",
  )
    .bind(player)
    .all<{ snapshot: string }>();
  expect(results.map((row) => ({ ...row, snapshot: JSON.parse(row.snapshot) }))).toEqual(
    ["", ":対局募集中"].map((suffix) => ({
      target_id: player,
      target_account_id: player,
      room_id: null,
      game_id: null,
      dedup_key: `account:page:${player}:すずめ:${suffix}`,
      snapshot: { name: "すずめ", avatarImage: null, message: "対局募集中", source: "page" },
    })),
  );
  await env.DB.prepare("UPDATE profiles SET message = 'また対局しましょう' WHERE account_id = ?")
    .bind(player)
    .run();
  await expectResponse(await send(player), 200);
  await expectResponse(await send(player, "inappropriate_message"), 201);
});

test("ルームのひとこと通報はひとことを写し、理由に応じて重複を除く", async () => {
  const id = "0000000783";
  const player = "room-message-player";
  const sender = "room-message-sender";
  const room = env.GAME_ROOM.getByName(id);
  expect((await room.create({ roomId: id, name, gameId, hostId: player })).ok).toBe(true);
  expect((await room.join({ playerId: player, seat: 0 })).ok).toBe(true);
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts VALUES (?, 0), (?, 0)").bind(sender, player),
    env.DB.prepare(
      "INSERT INTO account_identities VALUES ('google', 'room-message-player', ?, 0)",
    ).bind(player),
    env.DB.prepare(
      "INSERT INTO profiles (account_id, display_name, updated_at) VALUES (?, 'すずめ', 0)",
    ).bind(player),
  ]);
  const options = deps("room-message");
  const send = (reason: string) =>
    reportResponse(
      post({ target: account(player, id), reason }),
      { ...session, accountId: sender },
      options,
    );
  await expectResponse(await send("inappropriate_message"), 404, "target_not_found");
  const setMessage = (message: string) =>
    env.DB.prepare("UPDATE profiles SET message = ? WHERE account_id = ?")
      .bind(message, player)
      .run();
  await setMessage("前のひとこと");
  await expectResponse(await send("other"), 201);
  await expectResponse(await send("inappropriate_message"), 201);
  await expectResponse(await send("inappropriate_message"), 200);
  await setMessage("今のひとこと");
  await expectResponse(await send("other"), 200);
  await expectResponse(await send("inappropriate_message"), 201);
  const { results } = await env.DB.prepare(
    "SELECT json_extract(snapshot, '$.message') AS message, dedup_key FROM reports WHERE target_id = ? ORDER BY id",
  )
    .bind(player)
    .all();
  const key = `account:${id}:${player}:すずめ:`;
  expect(results).toEqual([
    { message: "前のひとこと", dedup_key: key },
    { message: "前のひとこと", dedup_key: key + ":前のひとこと" },
    { message: "今のひとこと", dedup_key: key + ":今のひとこと" },
  ]);
});
