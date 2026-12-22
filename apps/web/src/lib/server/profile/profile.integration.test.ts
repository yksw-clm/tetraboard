import { env } from "cloudflare:workers";
import { expect, test } from "vitest";
import { autoAvatar } from "#lib/profile/avatars.ts";
import { HANDLE_WINDOW_MS } from "#lib/profile/handle-quota.ts";
import { load } from "../../../routes/(app)/account/+page.server";
import { PUT } from "../../../routes/api/account/profile/+server";
import { getAccount } from "../account/account";
import { loadOwnProfile, loadPlayers } from "./players";

const avatar = autoAvatar("profile");
const guest = "profile-guest";
const member = "profile-member";
const another = "profile-another";
const profile = { name: "すずめ", avatar };

async function addMember(id: string) {
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts VALUES (?, 0)").bind(id),
    env.DB.prepare("INSERT INTO account_identities VALUES ('google', ?, ?, 0)").bind(id, id),
  ]);
}

function readHistory(id: string) {
  return env.DB.prepare(
    "SELECT handle, claimed_at FROM handle_history WHERE account_id = ? ORDER BY claimed_at DESC, handle",
  )
    .bind(id)
    .all<{ handle: string; claimed_at: number }>();
}

async function loadAccountPage(id: string | null) {
  const event = { locals: { session: id ? { accountId: id } : null } } as Parameters<
    typeof load
  >[0];
  return load({
    ...event,
    parent: async () => ({
      account: await getAccount(env.DB, event.locals.session),
      availableProviders: [],
    }),
  });
}

async function put(
  accountId: string | null,
  body: object,
  origin = "https://example.com",
  contentType = "application/json",
) {
  const url = new URL("https://example.com/api/account/profile");
  const request = new Request(url, {
    method: "PUT",
    headers: { Origin: origin, "Content-Type": contentType },
    body: JSON.stringify(body),
  });
  return PUT({
    request,
    url,
    locals: { session: accountId ? { accountId } : null },
  } as Parameters<typeof PUT>[0]);
}

test("プロフィールを保存し、Origin、ログイン、ID の一意性を確かめる", async () => {
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts VALUES (?, 0), (?, 0), (?, 0)").bind(
      guest,
      member,
      another,
    ),
    env.DB.prepare(
      "INSERT INTO account_identities VALUES ('google', 'profile-member', ?, 0), ('google', 'profile-another', ?, 0)",
    ).bind(member, another),
  ]);
  const input = { name: " すずめ ", avatar };
  const forbidden = await put(guest, input, "https://other.example");
  expect(forbidden.status).toBe(403);
  expect(forbidden.headers.get("Cache-Control")).toBe("no-store");
  const unauthorized = await put(null, input);
  expect(unauthorized.status).toBe(401);
  expect(unauthorized.headers.get("Cache-Control")).toBe("no-store");
  expect(await (await put(guest, { ...input, handle: null })).json()).toEqual({
    error: { code: "handle_requires_login" },
  });
  for (const response of [
    await put(guest, { ...input, extra: "a".repeat(8192) }),
    await put(guest, input, "https://example.com", "text/plain"),
  ]) {
    expect(response.status).toBe(400);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual({ error: { code: "invalid_name" } });
  }
  const saved = await put(guest, input);
  expect(saved.headers.get("Cache-Control")).toBe("no-store");
  expect(await saved.json()).toEqual({
    profile: { name: "すずめ", avatar, handle: null, nameSet: true },
  });
  expect(await (await put(member, { ...input, handle: " @Example " })).json()).toMatchObject({
    profile: { handle: "example" },
  });
  expect(await (await put(guest, { ...input, name: "プレイヤー3F9A" })).json()).toEqual({
    error: { code: "reserved_name" },
  });
  const taken = await put(another, { ...input, handle: "EXAMPLE" });
  expect(taken.status).toBe(409);
  expect(await taken.json()).toEqual({ error: { code: "handle_taken" } });
  expect(await (await put(member, { ...input, handle: "" })).json()).toMatchObject({
    profile: { handle: null },
  });
  expect((await put(another, { ...input, handle: "EXAMPLE" })).status).toBe(409);
  expect((await put(member, { ...input, handle: "example" })).status).toBe(200);

  expect((await loadPlayers(env.DB, [member, guest])).get(member)).toMatchObject({
    handle: "example",
    deleted: false,
  });

  const concurrent = await Promise.all(
    [member, another].map((id) => put(id, { ...input, handle: "concurrent" })),
  );
  expect(concurrent.map(({ status }) => status).toSorted()).toEqual([200, 409]);
  expect(
    await env.DB.prepare(`
    SELECT p.account_id AS profile, h.account_id AS history
    FROM profiles p JOIN handle_history h ON h.handle = p.handle
    WHERE p.handle = 'concurrent'
  `).first(),
  ).toEqual({
    profile: concurrent[0]?.ok ? member : another,
    history: concurrent[0]?.ok ? member : another,
  });
});

test("未設定の名前とアイコンは統合後の内部 ID とログイン状態から引く", async () => {
  const source = "profile-source-1234";
  const target = "profile-target-5678";
  const unknown = "profile-unknown-abcd";
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts VALUES (?, 0), (?, 0)").bind(source, target),
    env.DB.prepare("INSERT INTO account_identities VALUES ('google', 'profile-target', ?, 0)").bind(
      target,
    ),
    env.DB.prepare("INSERT INTO account_merges VALUES (?, ?, 0)").bind(source, target),
    env.DB.prepare("INSERT INTO profiles VALUES (?, '統合元の名前', NULL, ?, 0)").bind(
      source,
      avatar,
    ),
  ]);
  const fallback = {
    name: "プレイヤー5678",
    avatar: autoAvatar(target),
    handle: null,
    deleted: false,
  };
  expect(await loadPlayers(env.DB, [source, target, unknown])).toEqual(
    new Map([
      [source, fallback],
      [target, fallback],
      [unknown, { name: "ゲストabcd", avatar: autoAvatar(unknown), handle: null, deleted: false }],
    ]),
  );
});

test("直近 30 日で新しい @ID を 2 回まで数え、マイページに利用状況を返す", async () => {
  const id = "profile-window";
  const guestId = "profile-window-guest";
  await addMember(id);
  await env.DB.prepare("INSERT INTO accounts VALUES (?, 0)").bind(guestId).run();
  expect((await put(id, { ...profile, handle: "window_first" })).status).toBe(200);
  const firstAt = Date.now() - 60_000;
  await env.DB.prepare("UPDATE handle_history SET claimed_at = ? WHERE handle = 'window_first'")
    .bind(firstAt)
    .run();
  expect((await put(id, { ...profile, handle: "window_second" })).status).toBe(200);

  const denied = await put(id, { ...profile, handle: "window_third" });
  expect(denied.status).toBe(409);
  const nextAt = firstAt + HANDLE_WINDOW_MS;
  expect(await denied.json()).toEqual({
    error: { code: "handle_change_limited", limit: "window", nextAt },
  });
  expect((await loadAccountPage(id)).handleChange).toEqual({
    windowUsed: 2,
    totalUsed: 2,
    nextAt,
    pastHandles: ["window_first"],
  });
  expect(await loadAccountPage(guestId)).not.toHaveProperty("handleChange");
  expect(await loadAccountPage(null)).not.toHaveProperty("handleChange");

  await env.DB.prepare("UPDATE handle_history SET claimed_at = ? WHERE handle = 'window_first'")
    .bind(Date.now() - HANDLE_WINDOW_MS)
    .run();
  const concurrent = await Promise.all(
    ["window_third", "window_fourth"].map((handle) => put(id, { ...profile, handle })),
  );
  expect(concurrent.map(({ status }) => status).toSorted()).toEqual([200, 409]);
  expect((await readHistory(id)).results).toHaveLength(3);
});

test("移行した @ID を全部の回数に数え、再使用・削除・名前の保存は数えない", async () => {
  const id = "profile-total";
  await addMember(id);
  // 旧版の登録の時刻が 30 日より前なら、30 日の数に入らない。
  await env.DB.prepare("INSERT INTO handle_history VALUES ('legacy_handle', ?, ?)")
    .bind(id, Date.now() - HANDLE_WINDOW_MS - 60_000)
    .run();
  await env.DB.prepare(
    "INSERT INTO profiles (account_id, handle, updated_at) VALUES (?, 'legacy_handle', 0)",
  )
    .bind(id)
    .run();
  expect((await loadAccountPage(id)).handleChange).toEqual({
    windowUsed: 0,
    totalUsed: 1,
    nextAt: null,
    pastHandles: [],
  });
  await env.DB.prepare(`
    WITH RECURSIVE ids(n) AS (VALUES(1) UNION ALL SELECT n + 1 FROM ids WHERE n < 8)
    INSERT INTO handle_history SELECT 'total_old_' || n, ?, n FROM ids
  `)
    .bind(id)
    .run();
  expect((await put(id, { ...profile, handle: "total_tenth" })).status).toBe(200);
  const before = (await readHistory(id)).results;
  expect(before).toHaveLength(10);

  const denied = await put(id, { ...profile, handle: "total_eleventh" });
  expect(denied.status).toBe(409);
  expect(await denied.json()).toEqual({ error: { code: "handle_change_limited", limit: "total" } });
  expect((await put(id, { ...profile, handle: "legacy_handle" })).status).toBe(200);
  expect((await put(id, { ...profile, handle: "legacy_handle", name: "つばめ" })).status).toBe(200);
  expect((await put(id, { ...profile, handle: "" })).status).toBe(200);
  expect((await readHistory(id)).results).toEqual(before);
  expect((await loadAccountPage(id)).handleChange).toEqual({
    windowUsed: 1,
    totalUsed: 10,
    nextAt: null,
    pastHandles: [
      "total_tenth",
      "legacy_handle",
      ...Array.from({ length: 8 }, (_, i) => `total_old_${8 - i}`),
    ],
  });
});

test("切り替えの前 30 日以内に旧版で登録した人の @ID は 30 日の 1 回に数え、もう 1 回変えられる", async () => {
  const id = "profile-recent-legacy";
  await addMember(id);
  await env.DB.batch([
    env.DB.prepare("INSERT INTO handle_history VALUES ('recent_legacy', ?, ?)").bind(
      id,
      Date.now() - 60_000,
    ),
    env.DB.prepare(
      "INSERT INTO profiles (account_id, handle, updated_at) VALUES (?, 'recent_legacy', 0)",
    ).bind(id),
  ]);
  expect((await loadAccountPage(id)).handleChange).toMatchObject({ windowUsed: 1, totalUsed: 1 });
  expect((await put(id, { ...profile, handle: "recent_second" })).status).toBe(200);
  const denied = await put(id, { ...profile, handle: "recent_third" });
  expect(denied.status).toBe(409);
  expect(await denied.json()).toMatchObject({ error: { limit: "window" } });
});

test("プロフィール保存は本人ごとに 60 秒で 20 回まで数える", async () => {
  const id = "profile-rate-limit";
  const other = "profile-rate-other";
  await addMember(id);
  await addMember(other);
  for (let i = 0; i < 19; i++) {
    await env.PROFILE_RATE_LIMITER.limit({ key: `profile:${id}` });
  }
  expect((await put(id, profile)).status).toBe(400);
  const denied = await put(id, {});
  expect(denied.status).toBe(429);
  expect(denied.headers.get("Retry-After")).toBe("60");
  expect(await denied.json()).toEqual({ error: { code: "profile_limit" } });
  expect((await put(other, { ...profile, handle: null })).status).toBe(200);
});

test("今の決まりを通らない保存済みの名前は表示で未設定として扱う", async () => {
  const id = "profile-saved-1234";
  const savedName = "すず\u200Bめ";
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts VALUES (?, 0)").bind(id),
    env.DB.prepare("INSERT INTO profiles VALUES (?, ?, NULL, ?, 0)").bind(id, savedName, avatar),
  ]);

  expect(await loadOwnProfile(env.DB, id)).toEqual({
    name: "ゲスト1234",
    avatar,
    handle: null,
    nameSet: false,
  });
  expect((await loadPlayers(env.DB, [id])).get(id)?.name).toBe("ゲスト1234");
  expect(
    await env.DB.prepare("SELECT display_name FROM profiles WHERE account_id = ?").bind(id).first(),
  ).toEqual({ display_name: savedName });
});

test("profiles を直接書き込んでも @ID の最初の持ち主と取得時刻を守る", async () => {
  const owner = "trigger-owner";
  const other = "trigger-other";
  await env.DB.prepare("INSERT INTO accounts VALUES (?, 0), (?, 0)").bind(owner, other).run();
  const insert = env.DB.prepare(
    "INSERT INTO profiles (account_id, handle, updated_at) VALUES (?, ?, ?)",
  );
  const update = env.DB.prepare(
    "UPDATE profiles SET handle = ?, updated_at = ? WHERE account_id = ?",
  );
  const history = env.DB.prepare(
    "SELECT handle, account_id, claimed_at FROM handle_history WHERE account_id IN (?, ?) ORDER BY handle",
  ).bind(owner, other);

  await insert.bind(owner, "first_handle", 10).run();
  await env.DB.prepare("DELETE FROM profiles WHERE account_id = ?").bind(owner).run();
  await expect(insert.bind(other, "first_handle", 20).run()).rejects.toThrow("handle_taken");
  await insert.bind(owner, "first_handle", 30).run();

  await update.bind("next_handle", 40, owner).run();
  await insert.bind(other, null, 50).run();
  await expect(update.bind("first_handle", 60, other).run()).rejects.toThrow("handle_taken");
  await update.bind("first_handle", 70, owner).run();
  const saved = await env.DB.prepare(
    "SELECT account_id, handle FROM profiles WHERE account_id IN (?, ?) ORDER BY account_id",
  )
    .bind(owner, other)
    .all();
  expect(saved.results).toEqual([
    { account_id: other, handle: null },
    { account_id: owner, handle: "first_handle" },
  ]);
  expect((await history.all()).results).toEqual([
    { handle: "first_handle", account_id: owner, claimed_at: 10 },
    { handle: "next_handle", account_id: owner, claimed_at: 40 },
  ]);
});

test("記録だけのアカウントは旧版の名前と自動のアイコンを使う", async () => {
  const valid = "record-name-5678";
  const invalid = "record-name-1234";
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts VALUES (?, 0), (?, 0)").bind(valid, invalid),
    env.DB.prepare("INSERT INTO legacy_record_accounts VALUES (?, ?), (?, ?)").bind(
      valid,
      "四つ葉",
      invalid,
      "すず\u200Bめ",
    ),
  ]);
  const players = await loadPlayers(env.DB, [valid, invalid]);
  expect(players.get(valid)).toEqual({
    name: "四つ葉",
    avatar: autoAvatar(valid),
    handle: null,
    deleted: false,
    recordOnly: true,
  });
  expect(players.get(invalid)).toMatchObject({ name: "ゲスト1234", recordOnly: true });
  expect(await loadOwnProfile(env.DB, valid)).toMatchObject({ name: "四つ葉", nameSet: true });
  expect(await loadOwnProfile(env.DB, invalid)).toMatchObject({
    name: "ゲスト1234",
    nameSet: false,
  });
});
