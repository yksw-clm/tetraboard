import type { GameRoomRpc } from "@tetraboard/realtime-api";
import { env, withEnv } from "cloudflare:workers";
import { expect, onTestFinished, test, vi } from "vitest";
import { actions as userActions } from "../../../routes/admin/users/[id]/+page.server";
import { actions as reportActions } from "../../../routes/admin/reports/+page.server";
import { createGuest, resolveSession } from "../account/session";
import { cleanupReports, REPORT_RETENTION_MS } from "../report/retention";
import { reportDetails } from "./reports";
import { moderateSuspension, readAdminSuspension } from "./suspensions";
import { findAdminUser } from "./user-detail";
import { searchAdminUsers } from "./users";
import { suspensionDayMs } from "#lib/suspension/options.ts";

const db = env.DB;
const deps = { rooms: env.GAME_ROOM, queues: env.MATCH_QUEUE };
const now = Date.now();
const operator = { adminId: "suspension-operator", admins: new Set(["suspension-admin"]) };

function form(period = "7d", reason = "harassment") {
  const data = new FormData();
  data.set("period", period);
  data.set("reason", reason);
  data.set("memo", "運営メモ");
  return data;
}

function account(id: string) {
  return db.prepare("INSERT INTO accounts (id, created_at) VALUES (?, ?)").bind(id, now);
}

test("セッションに利用停止の理由と期限を返す", async () => {
  const request = new Request("https://example.com");
  const guest = await createGuest(db, request, now);
  const sessionRequest = new Request(request.url, {
    headers: { Cookie: guest.setCookie.split(";")[0]! },
  });
  const options = { ...operator, id: guest.accountId, action: "suspend" as const, now };
  expect(await moderateSuspension(db, deps, { ...options, form: form("1d") })).toBeNull();
  expect((await resolveSession(db, sessionRequest, now)).session?.suspension).toEqual({
    reason: "harassment",
    endsAt: now + suspensionDayMs,
  });
  expect(
    (await resolveSession(db, sessionRequest, now + suspensionDayMs)).session?.suspension,
  ).toBeNull();
  expect(await moderateSuspension(db, deps, { ...options, form: form("none", "spam") })).toBeNull();
  expect(
    (await resolveSession(db, sessionRequest, now + suspensionDayMs)).session?.suspension,
  ).toEqual({ reason: "spam", endsAt: null });
});

test("利用を止めて期間を変え、期限切れを片付け、利用停止を解除する", async () => {
  const id = crypto.randomUUID();
  await db.batch([
    account(id),
    account("expired-suspension"),
    db
      .prepare("INSERT INTO account_suspensions VALUES ('expired-suspension', 'spam', ?, ?, ?)")
      .bind(now - suspensionDayMs, now, operator.adminId),
  ]);
  const options = { ...operator, id, action: "suspend" as const, now, form: form() };
  expect(await moderateSuspension(db, deps, options)).toBeNull();
  expect(
    await db
      .prepare("SELECT 1 FROM account_suspensions WHERE account_id = 'expired-suspension'")
      .first(),
  ).toBeNull();
  expect((await searchAdminUsers(db, id, now)).users[0]?.suspended).toBe(true);

  const changedAt = now + 10;
  expect(
    await moderateSuspension(db, deps, {
      ...options,
      now: changedAt,
      form: form("30d", "spam"),
    }),
  ).toBeNull();
  // 期間を変えても、止めた回数は増えない。
  expect(await readAdminSuspension(db, id, changedAt, operator)).toMatchObject({
    count: 1,
    active: {
      reason: "spam",
      startsAt: changedAt,
      endsAt: changedAt + 30 * suspensionDayMs,
      memo: "運営メモ",
    },
  });

  const release = { ...options, action: "unsuspend" as const, now: changedAt + 10 };
  expect(await moderateSuspension(db, deps, release)).toBeNull();
  expect(await moderateSuspension(db, deps, release)).toMatchObject({
    status: 409,
    data: { message: "すでに解除されています。" },
  });
  const later = changedAt + REPORT_RETENTION_MS + 1;
  await db.batch(cleanupReports(db, later));
  expect(await findAdminUser(db, id, "actions", "", later)).toMatchObject({
    content: {
      rows: [
        { action: "unsuspend", detail: null },
        {
          action: "suspend",
          detail: JSON.stringify({
            reason: "spam",
            endsAt: changedAt + 30 * suspensionDayMs,
            changed: true,
          }),
        },
        {
          action: "suspend",
          detail: JSON.stringify({ reason: "harassment", endsAt: now + 7 * suspensionDayMs }),
        },
      ],
    },
  });
  expect((await searchAdminUsers(db, id, later)).users[0]?.suspended).toBe(false);
});

test("ユーザーのページから操作し、記録のタブに戻る", async () => {
  const id = crypto.randomUUID();
  await account(id).run();
  for (const action of ["suspend", "unsuspend"] as const) {
    const body = form();
    body.set("accountId", id);
    const url = new URL(`https://example.com/admin/users/${id}?/${action}&tab=actions`);
    const request = new Request(url, { method: "POST", body });
    await expect(
      userActions[action]({
        request,
        url,
        params: { id },
        locals: { admin: operator.adminId, session: null },
      } as Parameters<typeof userActions.suspend>[0]),
    ).rejects.toMatchObject({
      status: 303,
      location: `/admin/users/${id}?tab=actions`,
    });
  }
  expect(await readAdminSuspension(db, id, now, operator)).toMatchObject({
    active: null,
    count: 1,
  });
});

test("管理者、本人、退会、旧版の記録、統合元への操作と誤った入力を断る", async () => {
  await db.batch([
    ...["suspension-admin", operator.adminId, "legacy-suspension", "valid-suspension"].map(account),
    db.prepare("INSERT INTO deleted_accounts VALUES ('deleted-suspension', ?)").bind(now),
    db.prepare("INSERT INTO legacy_record_accounts VALUES ('legacy-suspension', '旧版')"),
    db
      .prepare("INSERT INTO account_merges VALUES ('merged-suspension', 'valid-suspension', ?)")
      .bind(now),
  ]);
  const options = { ...operator, action: "suspend" as const, now, form: form() };
  for (const id of [
    "suspension-admin",
    operator.adminId,
    "deleted-suspension",
    "legacy-suspension",
    "merged-suspension",
    "unknown",
  ]) {
    expect(await moderateSuspension(db, deps, { ...options, id })).toMatchObject({
      status: 400,
    });
  }
  for (const data of [form("unknown"), form("7d", "unknown")]) {
    expect(
      await moderateSuspension(db, deps, {
        ...options,
        id: "valid-suspension",
        form: data,
      }),
    ).toMatchObject({ status: 400 });
  }
});

test("発言の通報から統合先の利用を止め、対象の通報をまとめて対応済みにする", async () => {
  const target = { kind: "chat_message", id: "suspension-message" } as const;
  const id = crypto.randomUUID();
  const source = "suspension-source";
  await db.batch([
    account(id),
    db.prepare("INSERT INTO account_merges VALUES (?, ?, ?)").bind(source, id, now),
    ...["first", "second"].map((row) =>
      db
        .prepare(`INSERT INTO reports
        (id, reporter_id, target_kind, target_id, target_account_id, snapshot, reason, status, dedup_key, created_at)
        VALUES (?, ?, 'chat_message', ?, ?, ?, 'other', 'open', ?, ?)`)
        .bind(row, row, target.id, source, JSON.stringify({ playerId: source }), row, now),
    ),
  ]);
  const body = form("7d");
  body.set("target", target.kind + ":" + target.id);
  body.set("accountId", id);
  const request = new Request("https://example.com/admin/reports?/suspend", {
    method: "POST",
    body,
  });
  await expect(
    reportActions.suspend({
      request,
      locals: { admin: operator.adminId, session: null },
    } as Parameters<typeof reportActions.suspend>[0]),
  ).rejects.toMatchObject({
    status: 303,
    location: "/admin/reports?status=resolved&target=chat_message%3Asuspension-message",
  });
  const { results } = await db
    .prepare("SELECT status, action_id, handled_at FROM reports WHERE target_id = ?")
    .bind(target.id)
    .all<{ status: string; action_id: string; handled_at: number }>();
  expect(results).toHaveLength(2);
  expect(
    results.every(
      (row) =>
        row.status === "resolved" &&
        row.action_id === results[0]!.action_id &&
        row.handled_at >= now,
    ),
  ).toBe(true);
  expect(
    await db
      .prepare("SELECT target_id, report_count FROM moderation_actions WHERE id = ?")
      .bind(results[0]!.action_id)
      .first(),
  ).toEqual({ target_id: id, report_count: 2 });
  expect(await reportDetails(db, env.GAME_ROOM, "resolved", target, Date.now())).toMatchObject({
    actions: [{ action: "suspend", admin_id: operator.adminId }],
  });
});

test("通報の画面から解除しても、対象の未対応の通報は残す", async () => {
  const target = { kind: "account", id: crypto.randomUUID() } as const;
  await account(target.id).run();
  expect(
    await moderateSuspension(db, deps, {
      ...operator,
      id: target.id,
      action: "suspend",
      now,
      form: form(),
    }),
  ).toBeNull();
  await db
    .prepare(`INSERT INTO reports
    (id, reporter_id, target_kind, target_id, target_account_id, snapshot, reason, status, dedup_key, created_at)
    VALUES (?, 'reporter', 'account', ?, ?, '{}', 'other', 'open', ?, ?)`)
    .bind(crypto.randomUUID(), target.id, target.id, target.id, now)
    .run();
  const body = new FormData();
  body.set("target", target.kind + ":" + target.id);
  body.set("accountId", target.id);
  await expect(
    reportActions.unsuspend({
      request: new Request("https://example.com/admin/reports?/unsuspend", {
        method: "POST",
        body,
      }),
      locals: { admin: operator.adminId, session: null },
    } as Parameters<typeof reportActions.unsuspend>[0]),
  ).rejects.toMatchObject({ status: 303 });
  expect(
    await db
      .prepare("SELECT status, action_id FROM reports WHERE target_id = ?")
      .bind(target.id)
      .first(),
  ).toEqual({ status: "open", action_id: null });
  expect(
    await db
      .prepare(
        "SELECT report_count FROM moderation_actions WHERE action = 'unsuspend' AND target_id = ?",
      )
      .bind(target.id)
      .first("report_count"),
  ).toBe(0);
});

test("止めている間は、止める記録を 1 年を過ぎても消さない", async () => {
  const id = crypto.randomUUID();
  await account(id).run();
  expect(
    await moderateSuspension(db, deps, {
      ...operator,
      id,
      action: "suspend",
      now,
      form: form("none"),
    }),
  ).toBeNull();
  const later = now + 400 * suspensionDayMs;
  await db.batch(cleanupReports(db, later));
  expect(await readAdminSuspension(db, id, later, operator)).toMatchObject({
    active: { reason: "harassment", endsAt: null, memo: "運営メモ" },
  });
});

test("解除したあとは、止める記録も記録の時刻から 1 年で消す", async () => {
  const id = crypto.randomUUID();
  await account(id).run();
  const options = { ...operator, id, now, form: form("none") };
  expect(await moderateSuspension(db, deps, { ...options, action: "suspend" })).toBeNull();
  expect(await moderateSuspension(db, deps, { ...options, action: "unsuspend" })).toBeNull();
  await db.batch(cleanupReports(db, now + 366 * suspensionDayMs));
  expect(
    await db
      .prepare("SELECT COUNT(*) AS count FROM moderation_actions WHERE target_id = ?")
      .bind(id)
      .first("count"),
  ).toBe(0);
});

test("止めたときと保存し直したときに本人と統合元の席を外し、閉じたルームは外せたことにする", async () => {
  const id = crypto.randomUUID();
  const source = "suspend-rpc-source";
  const roomId = "0000000321";
  const ratedId = "0000000322";
  await db.batch([
    account(id),
    db.prepare("INSERT INTO account_merges VALUES (?, ?, ?)").bind(source, id, now),
    db
      .prepare(`INSERT INTO open_rooms
      (room_id, game_id, name, settings, status, seats, host_id, open_seats, listed, updated_at)
      VALUES (?, 'reversi', 'ルーム', '{}', 'waiting', '[]', ?, 0, 0, 0)`)
      .bind(roomId, id),
    db.prepare("INSERT INTO open_room_seats VALUES (?, ?)").bind(roomId, id),
    db.prepare("INSERT INTO rated_entries VALUES (?, 'reversi', ?, 0)").bind(id, roomId),
    db.prepare("INSERT INTO rated_entries VALUES (?, 'shogi', ?, 0)").bind(source, ratedId),
  ]);
  const suspendPlayer = vi.fn<GameRoomRpc["suspendPlayer"]>(async () => {
    const persisted = await db
      .prepare("SELECT reason FROM account_suspensions WHERE account_id = ?")
      .bind(id)
      .first("reason");
    expect(persisted).toBe("harassment");
    return { ok: true, value: null };
  });
  const getByName = vi.fn<(roomId: string) => { suspendPlayer: GameRoomRpc["suspendPlayer"] }>(
    () => ({ suspendPlayer }),
  );
  const options = { ...operator, id, action: "suspend" as const, form: form(), now };
  const endSession = vi.fn<() => Promise<void>>(async () => {});
  const queueByName = vi.fn<(name: string) => { endSession: typeof endSession }>(() => ({
    endSession,
  }));
  const bindings = { rooms: { getByName }, queues: { getByName: queueByName } };
  expect(await moderateSuspension(db, bindings, options)).toBeNull();
  expect(queueByName).toHaveBeenCalledExactlyOnceWith("rated");
  expect(endSession).toHaveBeenCalledExactlyOnceWith({ playerId: id, reason: "account_suspended" });
  expect(getByName.mock.calls).toEqual([[roomId], [ratedId]]);
  expect(suspendPlayer.mock.calls).toEqual([[{ playerId: id }], [{ playerId: source }]]);

  // 期間を変えずに保存し直しても外し直す。ルームが閉じていれば、外す席はもうない。
  suspendPlayer.mockClear();
  suspendPlayer.mockResolvedValue({ ok: false, error: { code: "room_not_found" } });
  expect(await moderateSuspension(db, bindings, { ...options, now: now + 10 })).toBeNull();
  expect(suspendPlayer.mock.calls).toEqual([[{ playerId: id }], [{ playerId: source }]]);

  // 待ち行列に届かなくても、席を外せていれば失敗にしない。
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  onTestFinished(() => log.mockRestore());
  endSession.mockRejectedValueOnce(new Error("endSession"));
  expect(await moderateSuspension(db, bindings, { ...options, now: now + 20 })).toBeNull();
});

test.each(["user", "report"] as const)(
  "退室の RPC が失敗しても利用停止を保存し、画面に知らせる (%s)",
  async (entry) => {
    const id = crypto.randomUUID();
    const roomId = crypto.randomUUID();
    await db.batch([
      account(id),
      db.prepare("INSERT INTO rated_entries VALUES (?, 'shogi', ?, 0)").bind(id, roomId),
      db
        .prepare(`INSERT INTO reports
      (id, reporter_id, target_kind, target_id, target_account_id, snapshot, reason, status, dedup_key, created_at)
      VALUES (?, 'reporter', 'account', ?, ?, '{}', 'other', 'open', ?, ?)`)
        .bind(id, id, id, id, now),
    ]);
    const suspendPlayer = vi
      .fn<GameRoomRpc["suspendPlayer"]>()
      .mockRejectedValue(new Error("席を外せませんでした"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const body = form("none");
    body.set("target", "account:" + id);
    body.set("accountId", id);
    const path = entry === "user" ? "/admin/users/" + id : "/admin/reports";
    const url = new URL(path + "?/suspend", "https://example.com");
    const request = new Request(url, { method: "POST", body });
    const action = entry === "user" ? userActions.suspend : reportActions.suspend;
    try {
      await expect(
        withEnv({ ...env, GAME_ROOM: { getByName: () => ({ suspendPlayer }) } }, () =>
          action({
            request,
            url,
            params: { id },
            locals: { admin: operator.adminId, session: null },
          } as never),
        ),
      ).rejects.toMatchObject({
        status: 303,
        location: expect.stringContaining("seatRemovalFailed=1"),
      });
      expect(suspendPlayer).toHaveBeenCalledExactlyOnceWith({ playerId: id });
      expect(log).toHaveBeenCalledWith(
        expect.objectContaining({ event: "room_suspend_failed", roomId }),
      );
      expect(await readAdminSuspension(db, id, Date.now(), operator)).toMatchObject({
        active: { reason: "harassment", endsAt: null },
      });
      expect(
        await db.prepare("SELECT status FROM reports WHERE id = ?").bind(id).first("status"),
      ).toBe(entry === "report" ? "resolved" : "open");
    } finally {
      log.mockRestore();
    }
  },
);
