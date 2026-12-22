import { env } from "cloudflare:workers";
import { expect, test } from "vitest";
import type { UserTab } from "#lib/admin/presentation.ts";
import { load as searchLoad } from "../../../routes/admin/users/+page.server";
import { load as detailLoad } from "../../../routes/admin/users/[id]/+page.server";
import { ACTION_RETENTION_MS, REPORT_RETENTION_MS } from "../report/retention";
import { findAdminUser } from "./user-detail";
import { searchAdminUsers } from "./users";

const now = Date.now();
const roomId = "0000000499";
const db = env.DB;

const account = (accountId: string, at: number) =>
  db.prepare("INSERT INTO accounts VALUES (?, ?)").bind(accountId, at);
const profile = (accountId: string, name: string | null, handle: string | null = null) =>
  db
    .prepare(
      "INSERT INTO profiles (account_id, display_name, handle, updated_at) VALUES (?, ?, ?, 0)",
    )
    .bind(accountId, name, handle);
const identity = (accountId: string) =>
  db
    .prepare("INSERT INTO account_identities VALUES ('google', ?, ?, 123)")
    .bind("private-subject-" + accountId, accountId);
const merge = db.prepare("INSERT INTO account_merges VALUES (?, ?, 234)");
const deleted = db.prepare("INSERT INTO deleted_accounts VALUES (?, ?)");
const pastHandle = db.prepare("INSERT INTO handle_history VALUES (?, ?, 0)");

function report(
  key: string,
  reporter: string,
  target: string,
  at: number,
  actionId: string | null = null,
  kind = "account",
) {
  return db
    .prepare(`INSERT INTO reports
    (id, reporter_id, target_kind, target_id, target_account_id, snapshot, reason, note, status, dedup_key, created_at, action_id)
    VALUES (?, ?, ?, ?, ?, '{"roomName":"対局の部屋","name":"過去の名前"}', 'other', '自由記述', 'resolved', ?, ?, ?)`)
    .bind(key, reporter, kind, kind === "account" ? target : "message", target, key, at, actionId);
}

function action(key: string, target: string, at: number, kind = "account") {
  return db
    .prepare(`INSERT INTO moderation_actions
    (id, admin_id, action, target_kind, target_id, report_count, memo, detail, created_at)
    VALUES (?, ?, 'resolve', ?, ?, 1, '運営メモ', '{"from":"過去の名前"}', ?)`)
    .bind(key, "tb99-admin", kind, target, at);
}

function search(q: string) {
  return searchLoad({
    url: new URL("https://example.com/admin/users?" + new URLSearchParams({ q })),
    locals: { admin: "tb99-admin" },
  } as Parameters<typeof searchLoad>[0]);
}

function detail(accountId: string) {
  return detailLoad({
    url: new URL("https://example.com/admin/users/" + accountId + "?from=search"),
    params: { id: accountId },
    locals: { admin: "tb99-admin" },
  } as Parameters<typeof detailLoad>[0]);
}

test("入力の形で検索先を決め、内部 ID は表記まで完全一致で引く", async () => {
  const id = "1bc12345-6789-4321-8765-00000000babe";
  const source = "1BCDEFGHIJKLMNOPQRSTUVWXYZ123456";
  const retired = "13333333-3333-4333-8333-333333333333";
  await db.batch([account(id, 10), merge.bind(source, id), deleted.bind(retired, 20)]);
  const room = env.GAME_ROOM.getByName(roomId);
  expect(
    await room.create({ roomId, name: "確認する部屋", gameId: "four-reversi", hostId: id }),
  ).toMatchObject({ ok: true });
  expect(await search(" ")).toMatchObject({ result: { kind: "empty" } });
  expect(await search(roomId)).toMatchObject({
    result: { kind: "users", room: { name: "確認する部屋" }, users: [] },
  });
  for (const q of [id, source]) {
    const { result } = await search(q);
    expect(result).toMatchObject({ kind: "users", users: [{ id }] });
    expect(result.kind === "users" && result.users).toHaveLength(1);
  }
  expect(await search(source.toLowerCase())).toMatchObject({ result: { users: [] } });
  expect(await search(id.toUpperCase())).toMatchObject({ result: { users: [] } });
  expect(await search(retired)).toMatchObject({
    result: { users: [{ id: retired, deleted: true }] },
  });
});

test("ルーム ID の形の @ID と名前は、ルームの有無によらずユーザーも引く", async () => {
  const handleOwner = "5bc12345-6789-4321-8765-00000000cafe";
  const nameOwner = "5bc12345-6789-4321-8765-00000000face";
  const sharedRoom = "abcdefgh23";
  const missingRoom = "0000000599";
  await db.batch([
    account(handleOwner, 10),
    account(nameOwner, 20),
    identity(handleOwner),
    profile(handleOwner, "部屋と同じ", sharedRoom),
    profile(nameOwner, missingRoom),
  ]);
  expect(
    await env.GAME_ROOM.getByName(sharedRoom).create({
      roomId: sharedRoom,
      name: "同じ形の部屋",
      gameId: "four-reversi",
      hostId: nameOwner,
    }),
  ).toMatchObject({ ok: true });
  expect(await search(sharedRoom)).toMatchObject({
    result: { kind: "users", room: { name: "同じ形の部屋" }, users: [{ id: handleOwner }] },
  });
  expect(await search(missingRoom)).toMatchObject({
    result: { kind: "users", room: null, users: [{ id: nameOwner }] },
  });
});

test("名前の LIKE 記号は文字として扱い、現在と過去の @ID を重複なく引く", async () => {
  const id = "2bc12345-6789-4321-8765-00000000beef";
  const source = "2BCDEFGHIJKLMNOPQRSTUVWXYZ123456";
  const retired = "23333333-3333-4333-8333-333333333333";
  const guest = "24444444-4444-4444-8444-44444444beef";
  await db.batch([
    account(id, 10),
    account(guest, 20),
    identity(id),
    profile(id, "白%_\\くま", "kuma_now"),
    profile(guest, "白123くま"),
    merge.bind(source, id),
    deleted.bind(retired, 30),
    pastHandle.bind("kuma_old", id),
    pastHandle.bind("kuma_retired", retired),
  ]);
  const by = (q: string) => searchAdminUsers(db, q, now);
  expect((await by("くま")).users.map((user) => user.id)).toEqual([guest, id]);
  for (const q of ["%", "_", "\\"])
    expect((await by(q)).users.map((user) => user.id)).toEqual([id]);
  expect((await by("@KUMA_N")).users).toMatchObject([{ id, oldHandle: null }]);
  expect((await by("kuma")).users).toMatchObject([
    { id, oldHandle: "kuma_old" },
    { id: retired, deleted: true, oldHandle: "kuma_retired" },
  ]);
  expect((await by("now")).users).toEqual([]);
});

test("未設定の名前の種類を区別し、51 人目から省き、通報は統合元と期限を考慮する", async () => {
  const id = "3bc12345-6789-4321-8765-00000000beef";
  const source = "3BCDEFGHIJKLMNOPQRSTUVWXYZ123456";
  const guest = "34444444-4444-4444-8444-44444444beef";
  const extra = Array.from({ length: 51 }, (_, i) => [
    account(`extra-${i}`, i),
    profile(`extra-${i}`, "一覧の名前"),
  ]).flat();
  await db.batch([
    account(id, 100),
    identity(id),
    account(guest, 50),
    merge.bind(source, id),
    report("recent", guest, source, now),
    report("old", guest, id, now - REPORT_RETENTION_MS - 1),
    ...extra,
  ]);
  expect((await searchAdminUsers(db, "プレイヤーbeef", now)).users).toMatchObject([
    { id, receivedCount: 1 },
  ]);
  for (const query of ["ゲストｂｅｅｆ", "ゲ\uFE0Fストｂｅｅｆ"]) {
    expect((await searchAdminUsers(db, query, now)).users).toMatchObject([
      { id: guest, receivedCount: 0 },
    ]);
  }
  const page = await searchAdminUsers(db, "一覧", now);
  expect(page.limited).toBe(true);
  expect(page.users.map((user) => user.id)).toEqual(
    Array.from({ length: 50 }, (_, i) => `extra-${50 - i}`),
  );
});

test("今の決まりを通らない名前は、表示の形で検索に出し、詳細に保存された値を出す", async () => {
  const hidden = "6bc12345-6789-4321-8765-00000000d00d";
  const named = "6cc12345-6789-4321-8765-00000000d00d";
  await db.batch([
    account(hidden, 10),
    identity(hidden),
    profile(hidden, "名\u200B前"),
    account(named, 20),
    identity(named),
    profile(named, "ふつうの名前"),
  ]);
  const found = await searchAdminUsers(db, "プレイヤーd00d", now);
  expect(found.users).toMatchObject([
    { id: hidden, profile: { name: "プレイヤーd00d", nameSet: false } },
  ]);
  expect((await searchAdminUsers(db, "名", now)).users.map((user) => user.id)).toContain(hidden);
  expect(await detail(hidden)).toMatchObject({
    user: { storedName: "名<U+200B>前", profile: { name: "プレイヤーd00d" } },
  });
  expect(await detail(named)).toMatchObject({ user: { storedName: null } });
});

test("詳細は統合先へ転送し、退会した人と知らない ID を区別する", async () => {
  const id = "4bc12345-6789-4321-8765-00000000beef";
  const source = "4BCDEFGHIJKLMNOPQRSTUVWXYZ123456";
  const retired = "43333333-3333-4333-8333-333333333333";
  await db.batch([
    account(id, 10),
    identity(id),
    profile(id, "今の名前", "detail_now"),
    pastHandle.bind("detail_old", id),
    merge.bind(source, id),
    deleted.bind(retired, 20),
    db
      .prepare(
        `INSERT INTO open_rooms (room_id, game_id, name, settings, status, seats, host_id, open_seats, listed, updated_at) VALUES (?, 'four-reversi', '対局の部屋', '{}', 'playing', '[]', ?, 0, 0, 0)`,
      )
      .bind(roomId, id),
    db.prepare("INSERT INTO open_room_seats VALUES (?, ?)").bind(roomId, id),
    report("retired-in", id, retired, now),
  ]);
  await expect(detail(source)).rejects.toMatchObject({
    status: 302,
    location: `/admin/users/${id}?merged=${source}&from=search`,
  });
  const live = await detail(id);
  expect(live.user).toMatchObject({
    kind: "user",
    liveDetails: {
      providers: [{ provider: "google", created_at: 123 }],
      handles: [{ handle: "detail_old" }],
      merges: [{ source_account_id: source, merged_at: 234 }],
      rooms: [{ room_id: roomId, game_id: "four-reversi", status: "playing" }],
    },
  });
  expect(JSON.stringify(live)).not.toContain("private-subject");
  expect(await detail(retired)).toMatchObject({
    user: {
      kind: "user",
      deleted: true,
      at: 20,
      liveDetails: null,
      profile: { name: "退会したプレイヤー" },
      counts: { received: 1 },
    },
  });
  expect(await detail("unknown")).toMatchObject({ user: { kind: "unknown" } });
});

test("各タブは統合元を含め、同時刻の 21 件を続きから読める", async () => {
  const id = "5bc12345-6789-4321-8765-00000000beef";
  const source = "5BCDEFGHIJKLMNOPQRSTUVWXYZ123456";
  const retired = "53333333-3333-4333-8333-333333333333";
  const guest = "54444444-4444-4444-8444-44444444beef";
  await db.batch([
    account(id, 10),
    identity(id),
    merge.bind(source, id),
    deleted.bind(retired, 20),
    report("old-received", guest, id, now - REPORT_RETENTION_MS - 1),
    report("old-sent", id, retired, now - REPORT_RETENTION_MS - 1),
    report("link", guest, source, now - REPORT_RETENTION_MS - 1, "linked", "chat_message"),
    action("linked", "message", now - REPORT_RETENTION_MS - 1, "chat_message"),
    action("old-action", source, now - ACTION_RETENTION_MS - 1),
  ]);
  for (let i = 0; i < 21; i++) {
    const key = String(i).padStart(2, "0");
    await db.batch([
      report("received-" + key, guest, source, now),
      report("sent-" + key, source, retired, now),
      action("action-" + key, source, now),
      db
        .prepare(`INSERT INTO matches (id, public_id, game_id, rules_version, settings, seat_count, started_at, ended_at, outcome_detail, rated)
        VALUES (?, ?, 'reversi', 1, '{}', 2, 0, ?, '{}', 1)`)
        .bind(key, "public-" + key, now),
      db
        .prepare(`INSERT INTO match_players (match_id, seat, kind, account_id, rank, ended_at)
        VALUES (?, 0, 'human', ?, 1, ?), (?, 1, 'human', ?, 2, ?)`)
        .bind(key, source, now, key, retired, now),
    ]);
  }
  async function read(tab: UserTab, before = "") {
    const user = await findAdminUser(db, id, tab, before, now);
    if (user.kind !== "user") throw Error("ユーザーが見つかりません");
    return user;
  }
  for (const tab of ["matches", "received", "actions", "sent"] as const) {
    const first = await read(tab, "broken");
    expect(first.hasCursor).toBe(false);
    expect(first.counts[tab]).toBe(tab === "actions" ? 22 : 21);
    expect(first.content.rows).toHaveLength(20);
    expect(first.content.before).not.toBeNull();
    const rest = await read(tab, first.content.before!);
    expect(rest.hasCursor).toBe(true);
    expect(rest.content.rows).toHaveLength(tab === "actions" ? 2 : 1);
    expect(rest.content.before).toBeNull();
    const expected = {
      matches: [
        { publicId: "public-00", rated: true, opponents: [{ name: "退会したプレイヤー" }] },
      ],
      received: [{ id: "received-00" }],
      actions: [{ id: "action-00" }, { id: "linked", detail: null }],
      sent: [{ id: "sent-00", targetName: "退会したプレイヤー", reporter_kind: "ログイン" }],
    };
    expect(rest.content.rows).toMatchObject(expected[tab]);
    expect(rest.content.rows[0]).not.toHaveProperty("note");
  }
});

test("管理画面は記録だけのアカウントを名前と内部 ID で引ける", async () => {
  const id = "abcdef00-0000-4000-8000-000000000099";
  const name = "旧版の夕凪";
  await db.batch([
    account(id, now),
    db.prepare("INSERT INTO legacy_record_accounts VALUES (?, ?)").bind(id, name),
  ]);
  for (const query of ["夕凪", id]) {
    await expect(searchAdminUsers(db, query, now)).resolves.toMatchObject({
      users: [{ id, recordOnly: true, member: false, profile: { name } }],
    });
  }
  await expect(findAdminUser(db, id, "matches", "", now)).resolves.toMatchObject({
    kind: "user",
    recordOnly: true,
    profile: { name },
  });
});
