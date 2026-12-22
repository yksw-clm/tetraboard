import { env, withEnv } from "cloudflare:workers";
import { afterEach, expect, test, vi } from "vitest";
import { handle } from "../../../hooks.server";
import { POST } from "../../../routes/api/account/images/avatars/+server";
import { GET } from "../../../routes/api/images/avatars/[id]/+server";
import { avatarPresets } from "#lib/profile/avatars.ts";
import { PUT } from "../../../routes/api/account/profile/+server";
import { avatarKey, avatarMaxBytes, avatarUploadLimit, avatarUploadWindow } from "./avatars";
import { sweepAvatarImages } from "./sweep";
import { png, vp8, webp } from "./test-image";

const uploadUrl = new URL("https://example.com/api/account/images/avatars");
afterEach(async () => {
  await env.DB.prepare("DELETE FROM avatar_images").run();
});

async function accounts(label: string) {
  const member = `avatar-${label}-member`;
  const source = `avatar-${label}-source`;
  const guest = `avatar-${label}-guest`;
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts VALUES (?, 0), (?, 0), (?, 0)").bind(
      member,
      source,
      guest,
    ),
    env.DB.prepare("INSERT INTO account_identities VALUES ('google', ?, ?, 0)").bind(
      member,
      member,
    ),
    env.DB.prepare("INSERT INTO account_merges VALUES (?, ?, 0)").bind(source, member),
  ]);
  return { member, source, guest };
}

function post(
  accountId: string | null,
  body = png(),
  origin = uploadUrl.origin,
  address = "192.0.2.1",
) {
  const request = new Request(uploadUrl, {
    method: "POST",
    headers: {
      Origin: origin,
      "CF-Connecting-IP": address,
      "Content-Type": "application/octet-stream",
    },
    body,
  });
  return POST({
    request,
    url: uploadUrl,
    locals: { session: accountId ? { accountId } : null },
  } as Parameters<typeof POST>[0]);
}

function putProfile(accountId: string, imageId: string) {
  const url = new URL("https://example.com/api/account/profile");
  const request = new Request(url, {
    method: "PUT",
    headers: { Origin: url.origin, "Content-Type": "application/json" },
    body: JSON.stringify({
      name: "すずめ",
      avatar: avatarPresets[0].id,
      handle: null,
      image: imageId,
    }),
  });
  return PUT({ request, url, locals: { session: { accountId } } } as Parameters<typeof PUT>[0]);
}

async function error(response: Response, status: number, code: string) {
  expect(response.status).toBe(status);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(await response.json()).toEqual({ error: { code } });
}

test("閉じているときは Origin より先に 404 を返す", async () => {
  const response = await (withEnv({ ...env, AVATAR_UPLOADS: undefined }, () =>
    post(null, png(), "https://other.example"),
  ) as Promise<Response>);
  expect(response.status).toBe(404);
});

test("上げる前に Origin、ログイン、接続元の上限、本文を確かめる", async () => {
  const { member, guest } = await accounts("validation");
  await error(await post(member, png(), "https://other.example"), 403, "forbidden");
  await error(await post(null), 401, "unauthorized");
  await error(await post(guest), 403, "image_requires_login");
  await error(await post(member, new Uint8Array(avatarMaxBytes + 1)), 413, "too_large");
  await error(await post(member, png({ width: 1 })), 400, "invalid_image");

  const limit = vi.fn<RateLimit["limit"]>(async () => ({ success: false }));
  const response = await (withEnv({ ...env, IMAGE_UPLOAD_RATE_LIMITER: { limit } }, () =>
    post(member),
  ) as Promise<Response>);
  expect(limit).toHaveBeenCalledWith({ key: "avatar-upload:192.0.2.1" });
  expect(response.headers.get("Retry-After")).toBe("60");
  await error(response, 429, "rate_limited");
});

test("直近 24 時間の上限を統合先で数え、並行した 6 回目を断る", async () => {
  const { member, source } = await accounts("limit");
  const now = Date.now();
  await env.DB.prepare(
    "INSERT INTO avatar_images VALUES ('yesterday', ?, 'png', 'pending', ?, NULL)",
  )
    .bind(member, now - avatarUploadWindow - 1)
    .run();
  const oldest = now - avatarUploadWindow + 60000;
  await env.DB.prepare("INSERT INTO avatar_images VALUES ('recent', ?, 'png', 'pending', ?, NULL)")
    .bind(member, oldest)
    .run();

  const responses = await Promise.all(
    [member, source, member, source, member].map((id) => post(id)),
  );
  expect(responses.map(({ status }) => status).toSorted()).toEqual([201, 201, 201, 201, 429]);
  const limited = responses.find(({ status }) => status === 429)!;
  const retry = Number(limited.headers.get("Retry-After"));
  expect(retry).toBeGreaterThanOrEqual(
    Math.ceil((oldest + avatarUploadWindow - Date.now()) / 1000),
  );
  expect(retry).toBeLessThanOrEqual(60);
  await error(limited, 429, "image_limit");

  for (const response of responses.filter(({ ok }) => ok)) {
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const { id } = (await response.json()) as { id: string };
    expect(
      await env.DB.prepare("SELECT account_id, format, state FROM avatar_images WHERE id = ?")
        .bind(id)
        .first(),
    ).toEqual({ account_id: member, format: "png", state: "pending" });
    expect((await env.IMAGE_BUCKET.head(avatarKey(id, "png")))?.httpMetadata?.contentType).toBe(
      "image/png",
    );
  }
});

test("R2 へ書けなければ行を取り消す", async () => {
  const { member } = await accounts("r2");
  const put = vi.fn<() => Promise<never>>(async () => {
    throw new Error("R2");
  });
  const response = await (withEnv({ ...env, IMAGE_BUCKET: { put } }, () =>
    post(member),
  ) as Promise<Response>);
  expect(response.status).toBe(503);
  expect(
    await env.DB.prepare("SELECT id FROM avatar_images WHERE account_id = ?").bind(member).first(),
  ).toBeNull();
});

async function image(
  state: "active" | "pending" | "retired",
  accountId: string,
  created = 0,
  retired: number | null = null,
) {
  const id = crypto.randomUUID();
  await env.DB.prepare("INSERT INTO avatar_images VALUES (?, ?, 'webp', ?, ?, ?)")
    .bind(id, accountId, state, created, retired)
    .run();
  const key = avatarKey(id, "webp");
  const object = await env.IMAGE_BUCKET.put(key, webp(vp8()));
  return { id, key, etag: object!.httpEtag };
}

function get(id: string, headers?: HeadersInit) {
  const url = new URL(`https://example.com/api/images/avatars/${id}`);
  const event = {
    url,
    request: new Request(url, { headers }),
    params: { id },
    locals: {},
    route: { id: "/api/images/avatars/[id]" },
  } as Parameters<typeof GET>[0];
  return handle({
    event,
    resolve: async () => GET(event),
  });
}

test("配信は有効な画像だけを返し、画像用の CSP と ETag を保つ", async () => {
  const member = "avatar-delivery-member";
  const guest = "avatar-delivery-deleted";
  const active = await image("active", member);
  const pending = await image("pending", member);
  const retired = await image("retired", member);
  const deleted = await image("active", guest);
  const missing = await image("active", member);
  await env.IMAGE_BUCKET.delete(missing.key);
  await env.DB.prepare("INSERT INTO deleted_accounts VALUES (?, 1)").bind(guest).run();

  const response = await get(active.id, { Cookie: "__Host-session=invalid" });
  expect(response.status).toBe(200);
  expect(response.headers.get("Content-Type")).toBe("image/webp");
  expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
  expect(response.headers.get("Content-Security-Policy")).toBe("default-src 'none'; sandbox");
  expect(response.headers.get("Cache-Control")).toBe("public, max-age=3600");
  expect(response.headers.get("Cross-Origin-Resource-Policy")).toBe("same-origin");
  expect(response.headers.get("ETag")).toBe(active.etag);
  expect(response.headers.has("Set-Cookie")).toBe(false);
  expect(new Uint8Array(await response.arrayBuffer())).toEqual(webp(vp8()));

  await vi.waitFor(async () => {
    const cached = await caches.default.match(
      `https://example.com/api/images/avatars/${active.id}`,
    );
    expect(cached?.status).toBe(200);
    await cached?.body?.cancel();
  });
  await env.IMAGE_BUCKET.delete(active.key);
  const cached = await get(active.id);
  expect(cached.status).toBe(200);
  await cached.body?.cancel();

  const conditional = await get(active.id, { "If-None-Match": active.etag });
  expect(conditional.status).toBe(304);
  expect(conditional.body).toBeNull();
  for (const id of [
    pending.id,
    retired.id,
    deleted.id,
    missing.id,
    crypto.randomUUID(),
    "unknown",
  ]) {
    const absent = await get(id);
    expect(absent.status).toBe(404);
    expect(absent.headers.get("Cache-Control")).toBe("no-store");
  }
});

test("古い pending と retired を古い順で 20 件まで片付ける", async () => {
  const { member } = await accounts("sweep");
  const now = avatarUploadWindow + 1000;
  const old = await image("pending", member, 1000);
  const retired = await image("retired", member, 100, 101);
  const referenced = await image("pending", member, 0);
  const recent = await image("pending", member, 1001);
  const active = await image("active", member, 0);
  // 作ってから 24 時間たたない退役の行は、回数を数えるので残す。
  const counted = await image("retired", member, 1001, 1002);
  await env.DB.prepare(
    "INSERT INTO profiles (account_id, updated_at, avatar_image) VALUES (?, 0, ?)",
  )
    .bind(member, referenced.id)
    .run();
  await env.DB.prepare(`
    WITH RECURSIVE numbers(n) AS (VALUES (1) UNION ALL SELECT n + 1 FROM numbers WHERE n < 19)
    INSERT INTO avatar_images
      SELECT 'old-' || n, ?, 'webp', 'retired', 900, 1100 + n FROM numbers
  `)
    .bind(member)
    .run();

  await sweepAvatarImages(env.DB, env.IMAGE_BUCKET, now);
  for (const { id, key } of [old, retired]) {
    expect(await env.IMAGE_BUCKET.head(key)).toBeNull();
    expect(
      await env.DB.prepare("SELECT id FROM avatar_images WHERE id = ?").bind(id).first(),
    ).toBeNull();
  }
  expect(
    (await env.DB.prepare("SELECT id FROM avatar_images").all<{ id: string }>()).results
      .map(({ id }) => id)
      .toSorted(),
  ).toEqual([referenced.id, recent.id, active.id, counted.id, "old-19"].toSorted());
  for (const { key } of [referenced, recent, active, counted]) {
    expect(await env.IMAGE_BUCKET.head(key)).not.toBeNull();
  }
});

test("上げては選び直しても、24 時間の回数は戻らない", async () => {
  const { member } = await accounts("cycle");
  for (let i = 0; i < avatarUploadLimit; i++) {
    const uploaded = await post(member, png(), uploadUrl.origin, "192.0.2.2");
    expect(uploaded.status).toBe(201);
    const { id } = (await uploaded.json()) as { id: string };
    const chosen = await putProfile(member, id);
    expect(chosen.status).toBe(200);
    await sweepAvatarImages(env.DB, env.IMAGE_BUCKET, Date.now());
  }
  await error(await post(member, png(), uploadUrl.origin, "192.0.2.2"), 429, "image_limit");
});
