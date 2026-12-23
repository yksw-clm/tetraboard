import { avatarKind, coverKind } from "#lib/images/kinds.ts";
import { env } from "cloudflare:workers";
import {
  TICKET_PROTOCOL,
  TICKET_PROTOCOL_PREFIX,
  type ServerMessage,
} from "@tetraboard/realtime-api";
import { assert, expect, onTestFinished, test } from "vitest";
import { actions } from "../../../routes/admin/reports/+page.server";
import { reportResponse } from "../report/http";
import { ACTION_RETENTION_MS, REPORT_RETENTION_MS } from "../report/retention";
import {
  hideChatMessage,
  listReports,
  moderateReports,
  openTargetCount,
  reportDetails,
} from "./reports";
import { findAdminUser } from "./user-detail";

const roomId = "0000000451";
const target = { kind: "room_name", id: roomId } as const;
const gameId = "four-reversi";
const now = Date.now();
const adminId = "test-admin";
const member = "test-member";
const guest = "test-guest";
const source = "test-merged";
const before = "前の名前";

function fixture(
  id: string,
  reporterId: string,
  createdAt: number,
  kind = "room_name",
  targetId = roomId,
  reason = "other",
) {
  return env.DB.prepare(`INSERT INTO reports
    (id, reporter_id, target_kind, target_id, target_account_id, room_id, game_id, snapshot, reason, note, dedup_key, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '自由記述', ?, ?)
  `).bind(
    id,
    reporterId,
    kind,
    targetId,
    kind === "account" ? targetId : null,
    roomId,
    gameId,
    JSON.stringify({ name: before, hostId: "test-host", status: "waiting" }),
    reason,
    kind === "room_name" ? `room_name:${targetId}` : `account:${roomId}:${targetId}`,
    createdAt,
  );
}

function oldAction(id: string, createdAt: number, detail: string | null = null) {
  return env.DB.prepare(`INSERT INTO moderation_actions
    (id, admin_id, action, target_kind, target_id, report_count, memo, detail, created_at)
    VALUES (?, ?, 'resolve', 'room_name', ?, 1, '運営メモ', ?, ?)
  `).bind(id, adminId, roomId, detail, createdAt);
}

test("集計は統合後の通報者を数え、ルーム名を戻して対応をまとめて記録する", async () => {
  const room = env.GAME_ROOM.getByName(roomId);
  expect(await room.create({ roomId, name: before, gameId, hostId: "test-host" })).toMatchObject({
    ok: true,
  });
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts VALUES (?, 0), (?, 0)").bind(member, guest),
    env.DB.prepare("INSERT INTO account_merges VALUES (?, ?, 0)").bind(source, member),
    env.DB.prepare("INSERT INTO account_identities VALUES ('google', 'test-subject', ?, 0)").bind(
      member,
    ),
    fixture("from-source", source, now),
    fixture("from-member", member, now - 1),
    fixture("from-guest", guest, now - 2),
    fixture("newest", member, now + 1, "account", guest),
    fixture("old", "old-reporter", now - REPORT_RETENTION_MS - 1),
    oldAction("old-action", now - ACTION_RETENTION_MS - 1),
    oldAction("aged-action", now - REPORT_RETENTION_MS - 1, JSON.stringify({ from: before })),
  ]);
  expect(await openTargetCount(env.DB, now)).toBe(2);
  expect(await listReports(env.DB, "open", now)).toMatchObject([
    { id: guest, members: 1, guests: 0 },
    { id: roomId, name: before, members: 1, guests: 1 },
  ]);
  expect(
    (await reportDetails(env.DB, env.GAME_ROOM, "open", target, now))?.reports.map(
      (row) => row.accountId,
    ),
  ).toEqual([member, member, guest]);

  const user = await findAdminUser(env.DB, member, "sent", "", now);
  expect(user).toMatchObject({ id: member, liveDetails: { providers: [{ provider: "google" }] } });
  if (user.kind !== "user" || user.content.tab !== "sent")
    throw new Error("統合先のアカウントが見つかりません");
  expect(user.content.rows.map((row) => row.id)).toEqual(["newest", "from-source", "from-member"]);
  expect(user.content.rows).toMatchObject([
    { target_kind: "account", room_name: null },
    { target_kind: "room_name", room_name: before },
    { target_kind: "room_name", room_name: before },
  ]);
  expect(user.content.rows[0]).not.toHaveProperty("note");

  const memo = " 改名\r\n確認 ";
  const send = () => {
    const form = new FormData();
    form.set("target", `room_name:${roomId}`);
    form.set("memo", memo);
    return actions.reset({
      request: new Request("https://example.com/admin/reports?/reset", {
        method: "POST",
        body: form,
      }),
      locals: {
        session: { accountId: adminId, tokenHash: "test-session", suspension: null },
        admin: adminId,
      },
    } as Parameters<typeof actions.reset>[0]);
  };
  await expect(send()).rejects.toMatchObject({ status: 303 });
  expect(await send()).toMatchObject({
    status: 409,
    data: { message: "すでに対応されています。" },
  });
  expect(await room.snapshot({ playerId: null })).toMatchObject({
    ok: true,
    value: { name: "四人リバーシの部屋" },
  });
  await expect
    .poll(() =>
      env.DB.prepare("SELECT name FROM open_rooms WHERE room_id = ?").bind(roomId).first("name"),
    )
    .toBe("四人リバーシの部屋");
  expect(await env.DB.prepare("SELECT id FROM reports WHERE id = 'old'").first()).toBeNull();
  expect(
    await env.DB.prepare("SELECT id FROM moderation_actions WHERE id = 'old-action'").first(),
  ).toBeNull();
  expect(
    await env.DB.prepare(
      "SELECT memo, detail FROM moderation_actions WHERE id = 'aged-action'",
    ).first(),
  ).toEqual({ memo: "運営メモ", detail: null });
  const record = await env.DB.prepare(
    "SELECT * FROM moderation_actions WHERE id != 'aged-action'",
  ).first();
  expect(record).toMatchObject({
    action: "reset_room_name",
    admin_id: adminId,
    target_id: roomId,
    report_count: 3,
    memo: "改名\n確認",
    detail: JSON.stringify({ from: before, to: "四人リバーシの部屋" }),
  });
  expect(
    (await reportDetails(env.DB, env.GAME_ROOM, "resolved", target, now))?.actions,
  ).toHaveLength(2);
  // 片付けが動く前でも、180 日を過ぎた detail は見せない。
  await oldAction(
    "unswept-action",
    now - REPORT_RETENTION_MS - 1,
    JSON.stringify({ from: before }),
  ).run();
  expect(
    (await reportDetails(env.DB, env.GAME_ROOM, "resolved", target, now))?.actions.map((row) => [
      row.id,
      row.detail,
    ]),
  ).toEqual([
    [record?.id, JSON.stringify({ from: before, to: "四人リバーシの部屋" })],
    ["unswept-action", null],
    ["aged-action", null],
  ]);
  expect(
    await env.DB.prepare(
      "SELECT COUNT(*) FROM reports WHERE action_id = ? AND handled_at IS NOT NULL AND status = 'resolved'",
    )
      .bind(record?.id)
      .first("COUNT(*)"),
  ).toBe(3);

  const gone = "0000000452";
  await fixture("gone", guest, now, "room_name", gone).run();
  const missing = { kind: "room_name", id: gone } as const;
  const input = { target: missing, adminId, memo: null, now };
  expect(
    await moderateReports(env.DB, env.GAME_ROOM, { ...input, action: "reset_room_name" }),
  ).toBe("room_not_found");
  expect((await reportDetails(env.DB, env.GAME_ROOM, "open", missing, now))?.reports).toHaveLength(
    1,
  );
  const outcomes = await Promise.all([
    moderateReports(env.DB, env.GAME_ROOM, { ...input, action: "resolve" }),
    moderateReports(env.DB, env.GAME_ROOM, { ...input, action: "dismiss" }),
  ]);
  expect(outcomes.toSorted()).toEqual(["already_handled", "handled"]);
  expect(
    await env.DB.prepare("SELECT COUNT(*) FROM moderation_actions WHERE target_id = ?")
      .bind(gone)
      .first("COUNT(*)"),
  ).toBe(1);

  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts VALUES ('test-new-reporter', 0)"),
    fixture("expired-duplicate", "test-new-reporter", now - REPORT_RETENTION_MS - 1),
    oldAction("expired-log", now - ACTION_RETENTION_MS - 1),
  ]);
  const received = await reportResponse(
    new Request("https://example.com/api/reports", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ target: { kind: "room_name", roomId }, reason: "other" }),
    }),
    { accountId: "test-new-reporter", tokenHash: "test-session", suspension: null },
    {
      db: env.DB,
      rooms: env.GAME_ROOM,
      limiter: { limit: async () => ({ success: true }) },
      now: () => now,
      newId: () => "received",
    },
  );
  expect(received.status).toBe(201);
  expect(
    await env.DB.prepare("SELECT id FROM reports WHERE id = 'expired-duplicate'").first(),
  ).toBeNull();
  expect(
    await env.DB.prepare("SELECT id FROM moderation_actions WHERE id = 'expired-log'").first(),
  ).toBeNull();
});

test("名前を戻すと統合先の表示名だけを消し、不適切な名前の通報だけを対応済みにする", async () => {
  const old = "reset-source";
  const current = "reset-member";
  const avatar = "a7e7ab0a-0001-4000-8000-000000000001";
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts VALUES (?, 0)").bind(current),
    env.DB.prepare("INSERT INTO account_merges VALUES (?, ?, 0)").bind(old, current),
    env.DB.prepare(
      "INSERT INTO profiles (account_id, display_name, handle, avatar_preset, updated_at) VALUES (?, '元の名前', 'reset_id', ?, 0)",
    ).bind(current, avatar),
    fixture("reset-report-1", "reporter-reset-1", now, "account", old, "inappropriate_name"),
    fixture("reset-report-2", "reporter-reset-2", now, "account", old, "inappropriate_name"),
    fixture("reset-report-3", "reporter-reset-3", now, "account", old, "harassment"),
  ]);
  const accountTarget = { kind: "account", id: old } as const;
  expect(
    await moderateReports(env.DB, env.GAME_ROOM, {
      target: accountTarget,
      action: "reset_display_name",
      memo: null,
      adminId,
      now,
    }),
  ).toBe("handled");
  expect(
    await env.DB.prepare(
      "SELECT display_name, handle, avatar_preset FROM profiles WHERE account_id = ?",
    )
      .bind(current)
      .first(),
  ).toEqual({
    display_name: null,
    handle: "reset_id",
    avatar_preset: avatar,
  });
  // 暴言の通報は、名前を戻しても残る。
  expect(
    (await reportDetails(env.DB, env.GAME_ROOM, "open", accountTarget, now))?.reports,
  ).toMatchObject([{ reason: "harassment" }]);
  const resolved = await reportDetails(env.DB, env.GAME_ROOM, "resolved", accountTarget, now);
  expect(resolved?.reports).toHaveLength(2);
  expect(resolved?.actions).toMatchObject([
    { action: "reset_display_name", detail: JSON.stringify({ from: "元の名前" }) },
  ]);
});

test.each([avatarKind, coverKind])(
  "$name を外すと統合先の画像をすべて退役させ、画像の通報だけに対応する",
  async (kind) => {
    const player = `reset-${kind.name}-member`;
    const merged = `reset-${kind.name}-source`;
    const accountTarget = { kind: "account", id: merged } as const;
    const [active, pending] = [crypto.randomUUID(), crypto.randomUUID()];
    await env.DB.batch([
      env.DB.prepare("INSERT INTO accounts VALUES (?, 0)").bind(player),
      env.DB.prepare("INSERT INTO account_merges VALUES (?, ?, 0)").bind(merged, player),
      env.DB.prepare(
        `INSERT INTO profiles (account_id, display_name, avatar_preset, ${kind.column}, updated_at) VALUES (?, 'すずめ', '絵柄', ?, 0)`,
      ).bind(player, active),
      env.DB.prepare(
        `INSERT INTO ${kind.table} (id, account_id, format, state, created_at, retired_at) VALUES (?1, ?3, 'webp', 'active', 0, NULL), (?2, ?3, 'webp', 'pending', 0, NULL)`,
      ).bind(active, pending, player),
      fixture(
        `${kind.name}-reset-other`,
        "avatar-reporter-1",
        now,
        "account",
        merged,
        "inappropriate_name",
      ),
    ]);
    const reset = () =>
      moderateReports(env.DB, env.GAME_ROOM, {
        target: accountTarget,
        adminId,
        action: kind.resetAction,
        memo: null,
        now,
      });
    expect(await reset()).toBe("already_handled");
    await fixture(
      `${kind.name}-reset-report`,
      "avatar-reporter-2",
      now,
      "account",
      merged,
      kind.reportReason,
    ).run();
    expect(
      (await reportDetails(env.DB, env.GAME_ROOM, "open", accountTarget, now))?.currentCover,
    ).toBe(kind === coverKind ? active : null);
    expect(await reset()).toBe("handled");
    expect(await reset()).toBe("already_handled");
    expect(
      await env.DB.prepare(
        `SELECT display_name, avatar_preset, ${kind.column} AS image FROM profiles WHERE account_id = ?`,
      )
        .bind(player)
        .first(),
    ).toEqual({ display_name: "すずめ", avatar_preset: "絵柄", image: null });
    expect(
      (
        await env.DB.prepare(`SELECT state, retired_at FROM ${kind.table} WHERE account_id = ?`)
          .bind(player)
          .all()
      ).results,
    ).toEqual([
      { state: "retired", retired_at: now },
      { state: "retired", retired_at: now },
    ]);
    expect(
      (
        await env.DB.prepare("SELECT reason, status FROM reports WHERE target_id = ? ORDER BY id")
          .bind(merged)
          .all()
      ).results,
    ).toEqual([
      { reason: "inappropriate_name", status: "open" },
      { reason: kind.reportReason, status: "resolved" },
    ]);
    expect(
      (
        await env.DB.prepare(
          "SELECT action, report_count, detail FROM moderation_actions WHERE target_id = ?",
        )
          .bind(merged)
          .all()
      ).results,
    ).toEqual([
      { action: kind.resetAction, report_count: 1, detail: JSON.stringify({ image: active }) },
    ]);
  },
);

async function chatReport(id: string, messageId: string, room: string, status = "open") {
  await env.DB.prepare(`
    INSERT INTO reports
      (id, reporter_id, target_kind, target_id, room_id, snapshot, reason, status, dedup_key, created_at)
    VALUES (?1, ?1, 'chat_message', ?2, ?3, '{}', 'spam', ?4, ?2, ?5)
  `)
    .bind(id, messageId, room, status, now)
    .run();
}

test("発言を伏せて通報を対応済みにし、戻す操作も記録する", async () => {
  const chatRoomId = "0000000452";
  const room = env.GAME_ROOM.getByName(chatRoomId);
  const playerId = "chat-writer";
  assert((await room.create({ roomId: chatRoomId, name: before, gameId, hostId: playerId })).ok);
  assert((await room.join({ playerId })).ok);
  const ticket = await room.issueTicket({ playerId });
  assert(ticket.ok);
  const realtime = (env as typeof env & { REALTIME: Fetcher }).REALTIME;
  const response = await realtime.fetch(`https://example.com/ws/rooms/${chatRoomId}`, {
    headers: {
      Upgrade: "websocket",
      "CF-Connecting-IP": "192.0.2.45",
      "Sec-WebSocket-Protocol": `${TICKET_PROTOCOL}, ${TICKET_PROTOCOL_PREFIX}${ticket.value.ticket}`,
    },
  });
  const socket = response.webSocket;
  assert(socket);
  const posted = new Promise<ServerMessage>((resolve) => {
    socket.addEventListener("message", ({ data }) => {
      const message = JSON.parse(data) as ServerMessage;
      if (message.type === "chat" && !message.replace) resolve(message);
    });
  });
  socket.accept();
  onTestFinished(() => socket.close());
  socket.send(JSON.stringify({ type: "chat", requestId: "reported", text: "通報する発言" }));
  const event = await posted;
  assert(event.type === "chat");
  const [message] = event.messages;
  assert(message);
  const chatTarget = { kind: "chat_message", id: message.id } as const;
  await chatReport("chat-open", chatTarget.id, chatRoomId);
  await chatReport("chat-dismissed", chatTarget.id, chatRoomId, "dismissed");
  const details = (status: "open" | "resolved" | "dismissed") =>
    reportDetails(env.DB, env.GAME_ROOM, status, chatTarget, now + 2);
  const moderate = (hidden: boolean) =>
    hideChatMessage(env.DB, env.GAME_ROOM, {
      adminId,
      target: chatTarget,
      hidden,
      memo: "運営メモ",
      now: now + Number(!hidden),
    });
  expect((await details("open"))?.chatMessageState).toEqual({ kind: "shown" });
  expect(await moderate(true)).toBe("handled");
  expect(await details("open")).toBeNull();
  const hidden = await room.chatMessage({ messageId: chatTarget.id });
  assert(hidden.ok);
  expect(hidden.value.hiddenAt).toEqual(expect.any(Number));
  expect((await details("resolved"))?.chatMessageState).toEqual({
    kind: "hidden",
    hiddenAt: hidden.value.hiddenAt,
  });
  const logged = () =>
    env.DB.prepare(`
      SELECT action, room_id, report_count, memo, detail FROM moderation_actions
      WHERE target_id = ? ORDER BY created_at
    `)
      .bind(chatTarget.id)
      .all();
  const hiddenAction = {
    action: "hide_chat_message",
    room_id: chatRoomId,
    report_count: 1,
    memo: "運営メモ",
    detail: null,
  };
  expect((await logged()).results).toEqual([hiddenAction]);
  expect(
    await env.DB.prepare(`
    SELECT r.status, a.action FROM reports r JOIN moderation_actions a ON a.id = r.action_id
    WHERE r.id = 'chat-open'
  `).first(),
  ).toEqual({ status: "resolved", action: "hide_chat_message" });
  expect(await moderate(false)).toBe("handled");
  expect(await room.chatMessage({ messageId: chatTarget.id })).toEqual({
    ok: true,
    value: { ...message, hiddenAt: null },
  });
  expect((await logged()).results).toEqual([
    hiddenAction,
    { ...hiddenAction, action: "unhide_chat_message", report_count: 0 },
  ]);
  for (const status of ["resolved", "dismissed"] as const) {
    expect((await details(status))?.actions.map(({ action }) => action)).toEqual([
      "unhide_chat_message",
      "hide_chat_message",
    ]);
  }
});

test("発言のルームがなければ通報を未対応のまま残す", async () => {
  const chatTarget = { kind: "chat_message", id: "gone-message" } as const;
  await chatReport("chat-gone", chatTarget.id, "0000000453");
  expect(
    await hideChatMessage(env.DB, env.GAME_ROOM, {
      adminId,
      target: chatTarget,
      hidden: true,
      memo: null,
      now,
    }),
  ).toBe("room_gone");
  expect(await reportDetails(env.DB, env.GAME_ROOM, "open", chatTarget, now)).toMatchObject({
    chatMessageState: { kind: "room_gone" },
    reports: [{ id: "chat-gone" }],
  });
});

test("ひとことの削除は統合先の保存値を記録し、ひとことの通報だけを対応済みにする", async () => {
  const id = "reset-message-source";
  const owner = "reset-message-member";
  const profileTarget = { kind: "account", id } as const;
  const original = "今の\u200Bひとこと";
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts VALUES (?, 0)").bind(owner),
    env.DB.prepare("INSERT INTO account_merges VALUES (?, ?, 0)").bind(id, owner),
    env.DB.prepare(
      "INSERT INTO profiles (account_id, display_name, message, favorite_games, updated_at) VALUES (?, 'すずめ', ?, '[\"shogi\"]', 0)",
    ).bind(owner, original),
    fixture("message-not-other", guest, now - 1, "account", id, "inappropriate_name"),
  ]);
  const reset = () =>
    moderateReports(env.DB, env.GAME_ROOM, {
      target: profileTarget,
      adminId,
      action: "reset_profile_message",
      memo: null,
      now,
    });
  expect(await reset()).toBe("already_handled");
  await env.DB.batch([
    fixture("message-report", member, now, "account", id, "inappropriate_message"),
    env.DB.prepare(
      "UPDATE reports SET snapshot = json_set(snapshot, '$.message', ?), room_id = NULL, game_id = NULL WHERE id = 'message-report'",
    ).bind("通報されたひとこと"),
  ]);
  expect(await reportDetails(env.DB, env.GAME_ROOM, "open", profileTarget, now)).toMatchObject({
    roomId: null,
    snapshot: { message: "通報されたひとこと" },
    currentMessage: "今の<U+200B>ひとこと",
  });
  expect(await reset()).toBe("handled");
  expect(await reset()).toBe("already_handled");
  expect(
    await env.DB.prepare(
      "SELECT display_name, message, favorite_games FROM profiles WHERE account_id = ?",
    )
      .bind(owner)
      .first(),
  ).toEqual({
    display_name: "すずめ",
    message: null,
    favorite_games: '["shogi"]',
  });
  expect(await reportDetails(env.DB, env.GAME_ROOM, "open", profileTarget, now)).toMatchObject({
    reports: [{ reason: "inappropriate_name" }],
  });
  expect(await reportDetails(env.DB, env.GAME_ROOM, "resolved", profileTarget, now)).toMatchObject({
    currentMessage: null,
    reports: [{ reason: "inappropriate_message" }],
    actions: [{ action: "reset_profile_message", detail: JSON.stringify({ message: original }) }],
  });
  const later = now + REPORT_RETENTION_MS + 1;
  await env.DB.prepare("UPDATE reports SET created_at = ? WHERE id = 'message-report'")
    .bind(later)
    .run();
  expect(
    await reportDetails(env.DB, env.GAME_ROOM, "resolved", profileTarget, later),
  ).toMatchObject({
    actions: [{ action: "reset_profile_message", detail: null }],
  });
});
