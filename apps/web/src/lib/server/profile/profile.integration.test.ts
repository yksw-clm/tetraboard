import { env, withEnv } from "cloudflare:workers";
import { expect, test } from "vitest";
import { autoAvatar } from "#lib/profile/avatars.ts";
import { HANDLE_WINDOW_MS } from "#lib/profile/handle-quota.ts";
import { load } from "../../../routes/(app)/account/+page.server";
import { PUT } from "../../../routes/api/account/profile/+server";
import { getAccount } from "../account/account";
import { loadOwnProfile, loadPlayers, profileRows, readPlayers } from "./players";
import { readProfileDetails } from "./details";
import { findPublicPlayer } from "./public-player";
import { GET as getPlayers } from "../../../routes/api/players/+server";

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
    url: new URL("https://example.com/account"),
    parent: async () => ({
      account: await getAccount(env.DB, event.locals.session),
      suspension: null,
      bell: { unread: false },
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
    profile: {
      name: "すずめ",
      avatar: { kind: "preset", id: avatar },
      handle: null,
      nameSet: true,
    },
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
    await env.DB.prepare(
      `
    SELECT p.account_id AS profile, h.account_id AS history
    FROM profiles p JOIN handle_history h ON h.handle = p.handle
    WHERE p.handle = 'concurrent'
  `,
    ).first(),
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
    env.DB.prepare(
      "INSERT INTO profiles (account_id, display_name, handle, avatar_preset, updated_at) VALUES (?, '統合元の名前', NULL, ?, 0)",
    ).bind(source, avatar),
  ]);
  const fallback = {
    name: "プレイヤー5678",
    avatar: { kind: "preset", id: autoAvatar(target) },
    handle: null,
    deleted: false,
  };
  expect(await loadPlayers(env.DB, [source, target, unknown])).toEqual(
    new Map([
      [source, fallback],
      [target, fallback],
      [
        unknown,
        {
          name: "ゲストabcd",
          avatar: { kind: "preset", id: autoAvatar(unknown) },
          handle: null,
          deleted: false,
        },
      ],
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
  await env.DB.prepare(
    `
    WITH RECURSIVE ids(n) AS (VALUES(1) UNION ALL SELECT n + 1 FROM ids WHERE n < 8)
    INSERT INTO handle_history SELECT 'total_old_' || n, ?, n FROM ids
  `,
  )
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

/**
 * 本物の binding は壁時計の分にそろえた窓で数えるため、埋める途中で分をまたぐと数が戻る（TB-95）。
 * キーごとに `limit` 回まで通す limiter に差し替え、数えたキーも確かめる。回数と窓の長さは
 * `deploy-env.test.ts` が設定で確かめる。
 */
function countingLimiter(limit: number) {
  const keys: string[] = [];
  return {
    keys,
    async limit({ key }: { key: string }) {
      keys.push(key);
      return { success: keys.filter((counted) => counted === key).length <= limit };
    },
  };
}

test("プロフィール保存は本人ごとに数え、上限を超えたら断る", async () => {
  const id = "profile-rate-limit";
  const other = "profile-rate-other";
  await addMember(id);
  await addMember(other);
  const limiter = countingLimiter(1);
  await (withEnv({ ...env, PROFILE_RATE_LIMITER: limiter }, async () => {
    expect((await put(id, profile)).status).toBe(400);
    const denied = await put(id, {});
    expect(denied.status).toBe(429);
    expect(denied.headers.get("Retry-After")).toBe("60");
    expect(await denied.json()).toEqual({ error: { code: "profile_limit" } });
    expect((await put(other, { ...profile, handle: null })).status).toBe(200);
  }) as Promise<void>);
  expect(limiter.keys).toEqual([`profile:${id}`, `profile:${id}`, `profile:${other}`]);
});

test("今の決まりを通らない保存済みの名前は表示で未設定として扱う", async () => {
  const id = "profile-saved-1234";
  const savedName = "すず\u200Bめ";
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts VALUES (?, 0)").bind(id),
    env.DB.prepare(
      "INSERT INTO profiles (account_id, display_name, handle, avatar_preset, updated_at) VALUES (?, ?, NULL, ?, 0)",
    ).bind(id, savedName, avatar),
  ]);

  expect(await loadOwnProfile(env.DB, id)).toEqual({
    name: "ゲスト1234",
    avatar: { kind: "preset", id: avatar },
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
    avatar: { kind: "preset", id: autoAvatar(valid) },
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

test("有効な画像だけをプリセットに優先して出す", async () => {
  const owner = "profile-image";
  const id = crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts VALUES (?, 0)").bind(owner),
    env.DB.prepare(
      `INSERT INTO avatar_images (id, account_id, format, state, created_at, retired_at) VALUES (?, ?, 'png', 'active', 0, NULL)`,
    ).bind(id, owner),
    env.DB.prepare(
      `
      INSERT INTO profiles (account_id, avatar_image, avatar_preset, updated_at)
      VALUES (?, ?, ?, 0)
    `,
    ).bind(owner, id, avatar),
  ]);
  async function readAvatars() {
    return [
      (await loadPlayers(env.DB, [owner])).get(owner)?.avatar,
      (await loadOwnProfile(env.DB, owner)).avatar,
    ];
  }
  const uploaded = { kind: "image", id, fallback: avatar };
  expect(await readAvatars()).toEqual([uploaded, uploaded]);
  await env.DB.prepare("UPDATE avatar_images SET state = 'retired' WHERE id = ?").bind(id).run();
  const preset = { kind: "preset", id: avatar };
  expect(await readAvatars()).toEqual([preset, preset]);
});

async function errorCode(response: Response) {
  return ((await response.json()) as { error: { code: string } }).error.code;
}

test("上げた画像を選び、外し、ほかの人の画像は選べない", async () => {
  const owner = "profile-image-owner";
  const other = "profile-image-other";
  const visitor = "profile-image-guest";
  await addMember(owner);
  await addMember(other);
  await env.DB.prepare("INSERT INTO accounts VALUES (?, 0)").bind(visitor).run();
  const first = "00000000-0000-4000-8000-000000000001";
  const second = "00000000-0000-4000-8000-000000000002";
  const foreign = "00000000-0000-4000-8000-000000000003";
  await env.DB.prepare(
    `
    INSERT INTO avatar_images (id, account_id, format, state, created_at)
    VALUES (?1, ?4, 'png', 'pending', ?6), (?2, ?4, 'webp', 'pending', ?6), (?3, ?5, 'png', 'pending', ?6)
  `,
  )
    .bind(first, second, foreign, owner, other, Date.now())
    .run();
  // 退役した行は片付けで消えることがあるので、退役していない行だけを見る。
  const states = async () =>
    (
      await env.DB.prepare(
        "SELECT id, state FROM avatar_images WHERE account_id = ? AND state <> 'retired' ORDER BY id",
      )
        .bind(owner)
        .all()
    ).results;
  const body = { ...profile, handle: null };

  const chosen = await put(owner, { ...body, image: first.toUpperCase() });
  expect(chosen.status).toBe(200);
  expect(await chosen.json()).toEqual({
    profile: {
      name: "すずめ",
      avatar: { kind: "image", id: first, fallback: avatar },
      handle: null,
      nameSet: true,
      message: null,
      favoriteGames: [],
    },
  });
  expect(await states()).toEqual([
    { id: first, state: "active" },
    { id: second, state: "pending" },
  ]);

  // 画像を省いた保存は、今の画像を残す。
  const kept = await put(owner, { ...body, name: "つばめ" });
  expect(((await kept.json()) as { profile: { avatar: unknown } }).profile.avatar).toEqual({
    kind: "image",
    id: first,
    fallback: avatar,
  });

  const switched = await put(owner, { ...body, image: second });
  expect(switched.status).toBe(200);
  expect(await states()).toEqual([{ id: second, state: "active" }]);

  // 退役した画像は選び直せない。
  const retired = await put(owner, { ...body, image: first });
  expect(retired.status).toBe(400);
  expect(await errorCode(retired)).toBe("invalid_avatar");
  const foreignResponse = await put(owner, { ...body, image: foreign });
  expect(foreignResponse.status).toBe(400);
  expect(await errorCode(foreignResponse)).toBe("invalid_avatar");
  const malformed = await put(owner, { ...body, image: "avatars/x" });
  expect(await errorCode(malformed)).toBe("invalid_avatar");
  const guestResponse = await put(visitor, { ...profile, image: foreign });
  expect(guestResponse.status).toBe(403);
  expect(await errorCode(guestResponse)).toBe("image_requires_login");

  const removed = await put(owner, { ...body, image: null });
  expect(((await removed.json()) as { profile: { avatar: unknown } }).profile.avatar).toEqual({
    kind: "preset",
    id: avatar,
  });
  expect(await states()).toEqual([]);
  const saved = await env.DB.prepare("SELECT avatar_image FROM profiles WHERE account_id = ?")
    .bind(owner)
    .first();
  expect(saved).toEqual({ avatar_image: null });
});

test("画像の受付は環境の設定と全体のスイッチの両方が開いているときに出す", async () => {
  const id = "profile-upload-settings";
  await addMember(id);
  expect((await loadAccountPage(id)).avatarUploads).toBe("open");
  const closed = await withEnv({ ...env, AVATAR_UPLOADS: "closed" }, () => loadAccountPage(id));
  expect(closed).toMatchObject({ avatarUploads: "closed" });
  for (const state of ["paused", "hidden"]) {
    await env.DB.prepare("INSERT OR REPLACE INTO image_switch VALUES (1, ?, ?, 0)")
      .bind(state, id)
      .run();
    expect((await loadAccountPage(id)).avatarUploads).toBe("closed");
  }
});

test("プロフィールと API は資格のある人にだけ Premium を返し、期限は返さない", async () => {
  const active = "profile-premium-active";
  const expired = "profile-premium-expired";
  const retired = "profile-premium-retired";
  const merged = "profile-premium-merged";
  const free = "profile-premium-free";
  const ids = [active, expired, retired, merged, free];
  const now = Date.now();
  const until = now + 60_000;

  for (const id of [active, expired, retired, free]) await addMember(id);
  await env.DB.batch([
    env.DB.prepare("INSERT INTO account_merges VALUES (?, ?, 0)").bind(merged, active),
    env.DB.prepare("INSERT INTO deleted_accounts VALUES (?, 0)").bind(retired),
    ...([active, expired, retired] as const).map((id) =>
      env.DB.prepare(
        `
        INSERT INTO premium_subscriptions
          (subscription_id, account_id, status, plan, current_period_start, current_period_end, cancel_at_period_end, updated_at)
        VALUES (?, ?, 'active', 'month', 0, ?, 1, 0)
      `,
      ).bind(id, id, id === expired ? now - 1 : until),
    ),
  ]);

  try {
    const { results } = await profileRows(env.DB, "SELECT value AS source_id FROM json_each(?)")
      .bind(JSON.stringify(ids))
      .all();
    const profiles = readPlayers(results, now);
    const expected = Object.fromEntries(
      ids.map((id) => [
        id,
        {
          name: expect.any(String),
          avatar: { kind: "preset", id: expect.any(String) },
          handle: null,
          deleted: id === retired,
          ...(id === active || id === merged ? { premium: true } : {}),
        },
      ]),
    );
    expect(Object.fromEntries(profiles)).toEqual(expected);

    const PLAYERS_RATE_LIMITER = { limit: async () => ({ success: true }) };
    await withEnv({ ...env, PLAYERS_RATE_LIMITER }, async () => {
      const url = new URL("https://example.test/api/players");
      url.searchParams.set("ids", ids.join(","));
      const response = await getPlayers({ url, request: new Request(url) } as Parameters<
        typeof getPlayers
      >[0]);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual(expected);
    });

    expect(await findPublicPlayer(env.DB, merged, false, now)).toMatchObject({
      kind: "player",
      id: active,
      premium: true,
    });
    for (const id of [expired, free]) {
      const player = await findPublicPlayer(env.DB, id, false, now);
      expect(player.kind).toBe("player");
      expect(player).not.toHaveProperty("premium");
    }
    expect(await findPublicPlayer(env.DB, retired, false, now)).toEqual({ kind: "deleted" });
  } finally {
    await env.DB.batch([
      env.DB.prepare("DELETE FROM account_merges WHERE source_account_id = ?").bind(merged),
      env.DB.prepare("DELETE FROM deleted_accounts WHERE account_id = ?").bind(retired),
      env.DB.prepare("DELETE FROM accounts WHERE id IN (SELECT value FROM json_each(?))").bind(
        JSON.stringify(ids),
      ),
    ]);
  }
});

test("メンバーがひとことと好きなゲームを保存し、省いた項目を保ち、空に戻せる", async () => {
  const id = "profile-details-member";
  await addMember(id);
  const details = { message: "対局募集中", favoriteGames: ["four-shogi", "reversi"] };
  const saved = await put(id, {
    ...profile,
    handle: "details_member",
    message: " 対局募集中　",
    favoriteGames: ["reversi", "four-shogi"],
  });
  expect(saved.status).toBe(200);
  expect(await saved.json()).toMatchObject({ profile: details });
  expect((await loadAccountPage(id)).details).toEqual(details);
  const kept = await put(id, { ...profile, name: "つばめ", handle: "details_member" });
  expect(kept.status).toBe(200);
  expect(await kept.json()).toMatchObject({ profile: details });
  const cleared = await put(id, { ...profile, handle: null, message: null, favoriteGames: [] });
  expect(cleared.status).toBe(200);
  expect(await cleared.json()).toMatchObject({ profile: { message: null, favoriteGames: [] } });
  expect(
    await env.DB.prepare("SELECT message, favorite_games FROM profiles WHERE account_id = ?")
      .bind(id)
      .first(),
  ).toEqual({ message: null, favorite_games: null });
});

test("ゲストにはひとことと好きなゲームの保存を許さず、メンバーの不正な入力も断る", async () => {
  const id = "profile-details-invalid";
  const visitor = "profile-details-guest";
  await addMember(id);
  await env.DB.prepare("INSERT INTO accounts VALUES (?, 0)").bind(visitor).run();
  for (const body of [{ message: null }, { favoriteGames: [] }]) {
    const response = await put(visitor, { ...profile, ...body });
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: { code: "details_require_login" } });
  }
  for (const [key, values, code] of [
    ["message", ["あ".repeat(31), "https://example.test", "対局\n募集中"], "invalid_message"],
    [
      "favoriteGames",
      [["unknown"], ["shogi", "shogi"], ["four-shogi", "gomoku", "shogi", "reversi"]],
      "invalid_favorite_games",
    ],
  ] as const) {
    for (const value of values) {
      const response = await put(id, { ...profile, [key]: value });
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: { code } });
    }
  }
});

test("公開ページとプレイヤー API はメンバーの通るひとことだけを読み、最近の対局には含めない", async () => {
  const id = "profile-details-public";
  const invalid = "profile-details-stored";
  const visitor = "profile-details-hidden";
  const retired = "profile-details-retired";
  const merged = "profile-details-merged";
  for (const memberId of [id, invalid, retired]) await addMember(memberId);
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts VALUES (?, 0)").bind(visitor),
    env.DB.prepare("INSERT INTO deleted_accounts VALUES (?, 0)").bind(retired),
    env.DB.prepare("INSERT INTO account_merges VALUES (?, ?, 0)").bind(merged, id),
    ...[id, invalid, visitor, retired].map((accountId) =>
      env.DB.prepare(
        "INSERT INTO profiles (account_id, updated_at, message, favorite_games) VALUES (?, 0, ?, ?)",
      ).bind(
        accountId,
        accountId === invalid ? "https://example.test" : "対局募集中",
        accountId === invalid ? '["unknown"]' : '["reversi","four-shogi"]',
      ),
    ),
  ]);
  const details = { message: "対局募集中", favoriteGames: ["four-shogi", "reversi"] };
  expect(await findPublicPlayer(env.DB, merged)).toMatchObject({ id, ...details });
  expect(await readProfileDetails(env.DB, merged)).toEqual(details);
  for (const hidden of [invalid, visitor]) {
    expect(await findPublicPlayer(env.DB, hidden)).toMatchObject({
      message: null,
      favoriteGames: [],
    });
  }
  expect((await loadAccountPage(visitor)).details).toBeUndefined();
  expect((await loadPlayers(env.DB, [id])).get(id)).not.toHaveProperty("message");

  const PLAYERS_RATE_LIMITER = { limit: async () => ({ success: true }) };
  await withEnv({ ...env, PLAYERS_RATE_LIMITER }, async () => {
    const url = new URL("https://example.test/api/players");
    url.searchParams.set("ids", [id, merged, invalid, visitor, retired].join(","));
    const response = await getPlayers({ url, request: new Request(url) } as Parameters<
      typeof getPlayers
    >[0]);
    expect(response.status).toBe(200);
    const players = (await response.json()) as Record<string, unknown>;
    for (const visible of [id, merged]) {
      expect(players[visible]).toHaveProperty("message", details.message);
    }
    for (const hidden of [invalid, visitor, retired]) {
      expect(players[hidden]).not.toHaveProperty("message");
    }
  });
});
