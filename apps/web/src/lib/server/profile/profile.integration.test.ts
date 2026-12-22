import { env } from "cloudflare:workers";
import { expect, test } from "vitest";
import { autoAvatar } from "#lib/profile/avatars.ts";
import { PUT } from "../../../routes/api/account/profile/+server";
import { loadPlayers } from "./players";

const avatar = autoAvatar("profile");
const guest = "profile-guest";
const member = "profile-member";
const another = "profile-another";

async function put(accountId: string | null, body: object, origin = "https://example.com") {
  const url = new URL("https://example.com/api/account/profile");
  const request = new Request(url, {
    method: "PUT",
    headers: { Origin: origin, "Content-Type": "application/json" },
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
  expect((await put(guest, input, "https://other.example")).status).toBe(403);
  expect((await put(null, input)).status).toBe(401);
  expect(await (await put(guest, { ...input, handle: null })).json()).toEqual({
    error: { code: "handle_requires_login" },
  });
  expect(await (await put(guest, input)).json()).toEqual({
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
