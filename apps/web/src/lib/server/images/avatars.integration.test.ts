import { avatarKind } from "#lib/images/kinds.ts";
import { env, withEnv } from "cloudflare:workers";
import { afterEach, expect, test, vi } from "vitest";
import { handle } from "../../../hooks.server";
import { POST } from "../../../routes/api/account/images/avatars/+server";
import { coverKind, imageKey } from "#lib/images/kinds.ts";
import { GET as adminCoverGet } from "../../../routes/admin/images/covers/[id]/+server";
import { GET as adminGet } from "../../../routes/admin/images/avatars/[id]/+server";
import { actions as switchActions } from "../../../routes/admin/images/+page.server";
import { GET } from "../../../routes/api/images/avatars/[id]/+server";
import { avatarPresets } from "#lib/profile/avatars.ts";
import { PUT } from "../../../routes/api/account/profile/+server";
import { avatarKey, avatarMaxBytes, avatarUploadLimit, avatarUploadWindow } from "./avatars";
import { sweepImages } from "./sweep";
import { jpeg, png, vp8, webp } from "./test-image";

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

function putProfile(accountId: string, imageId?: string | null) {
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
  const response = await (withEnv({ ...env, AVATAR_UPLOADS: "closed" }, () =>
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
    "INSERT INTO avatar_images (id, account_id, format, state, created_at, retired_at) VALUES ('yesterday', ?, 'png', 'pending', ?, NULL)",
  )
    .bind(member, now - avatarUploadWindow - 1)
    .run();
  const oldest = now - avatarUploadWindow + 60000;
  await env.DB.prepare(
    "INSERT INTO avatar_images (id, account_id, format, state, created_at, retired_at) VALUES ('recent', ?, 'png', 'pending', ?, NULL)",
  )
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

test("JPEG のアイコンを .jpg に置いて配信し、Exif 付きは断る", async () => {
  const { member } = await accounts("jpeg");
  const bytes = jpeg();
  const response = await post(member, bytes, uploadUrl.origin, "192.0.2.4");
  expect(response.status).toBe(201);
  const { id } = (await response.json()) as { id: string };
  expect(
    await env.DB.prepare("SELECT format FROM avatar_images WHERE id = ?").bind(id).first("format"),
  ).toBe("jpeg");
  expect((await env.IMAGE_BUCKET.head(`avatars/${id}.jpg`))?.httpMetadata?.contentType).toBe(
    "image/jpeg",
  );
  expect((await putProfile(member, id)).status).toBe(200);
  const delivered = await get(id);
  expect(delivered.status).toBe(200);
  expect(delivered.headers.get("Content-Type")).toBe("image/jpeg");
  expect(new Uint8Array(await delivered.arrayBuffer())).toEqual(bytes);
  await error(
    await post(member, jpeg({ exif: true }), uploadUrl.origin, "192.0.2.4"),
    400,
    "invalid_image",
  );
});

test("移した画像を直近のアップロードに数えず、退役時は待たずに片付ける", async () => {
  const { member } = await accounts("legacy-origin");
  const now = Date.now();
  const ids = Array.from({ length: avatarUploadLimit }, () => crypto.randomUUID());
  await env.DB.batch(
    ids.map((id) =>
      env.DB.prepare(`
    INSERT INTO avatar_images (id, account_id, format, state, created_at, origin)
    VALUES (?, ?, 'webp', 'active', ?, 'legacy')
  `).bind(id, member, now),
    ),
  );
  expect((await post(member, png(), uploadUrl.origin, "192.0.2.3")).status).toBe(201);
  const id = ids[0]!;
  const key = avatarKey(id, "webp");
  await env.IMAGE_BUCKET.put(key, webp(vp8()));
  await env.DB.prepare("UPDATE avatar_images SET state = 'retired', retired_at = ? WHERE id = ?")
    .bind(now, id)
    .run();
  await sweepImages(avatarKind, env.DB, env.IMAGE_BUCKET, now);
  expect(await env.IMAGE_BUCKET.head(key)).toBeNull();
  expect(
    await env.DB.prepare("SELECT id FROM avatar_images WHERE id = ?").bind(id).first(),
  ).toBeNull();
});

async function image(
  state: "active" | "pending" | "retired",
  accountId: string,
  created = 0,
  retired: number | null = null,
  format: "webp" | "jpeg" = "webp",
) {
  const id = crypto.randomUUID();
  await env.DB.prepare(
    "INSERT INTO avatar_images (id, account_id, format, state, created_at, retired_at) VALUES (?, ?, ?, ?, ?, ?)",
  )
    .bind(id, accountId, format, state, created, retired)
    .run();
  const key = format === "jpeg" ? `avatars/${id}.jpg` : avatarKey(id, "webp");
  const object = await env.IMAGE_BUCKET.put(key, format === "jpeg" ? jpeg() : webp(vp8()));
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
    expect(cached?.headers.get("Cache-Control")).toBe("public, max-age=300");
    await cached?.body?.cancel();
  });
  await env.IMAGE_BUCKET.delete(active.key);
  const cached = await get(active.id);
  expect(cached.status).toBe(200);
  expect(cached.headers.get("Cache-Control")).toBe("public, max-age=3600");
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
    INSERT INTO avatar_images (id, account_id, format, state, created_at, retired_at)
      SELECT 'old-' || n, ?, 'webp', 'retired', 900, 1100 + n FROM numbers
  `)
    .bind(member)
    .run();

  await sweepImages(avatarKind, env.DB, env.IMAGE_BUCKET, now);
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
    await sweepImages(avatarKind, env.DB, env.IMAGE_BUCKET, Date.now());
  }
  await error(await post(member, png(), uploadUrl.origin, "192.0.2.2"), 429, "image_limit");
});

test("全体のスイッチで受付、選択、表示を切り替え、変更したときだけ記録する", async () => {
  const { member } = await accounts("switch");
  const admin = "avatar-switch-admin";
  const url = new URL("https://example.com/admin/images");
  const change = (state: string, adminId = admin) => {
    const form = new FormData();
    form.set("state", state);
    return switchActions.default({
      request: new Request(url, { method: "POST", headers: { Origin: url.origin }, body: form }),
      url,
      locals: { admin: adminId },
    } as Parameters<typeof switchActions.default>[0]);
  };
  const active = await image("active", member, Date.now());
  const pending = await image("pending", member, Date.now());
  await expect(change("paused", "")).rejects.toMatchObject({ status: 404 });
  expect((await post(member)).status).toBe(201);
  expect((await putProfile(member, active.id)).status).toBe(200);
  await change("open");
  await change("paused");
  await change("paused");
  const limit = vi.fn<RateLimit["limit"]>(async () => ({ success: false }));
  const paused = await (withEnv({ ...env, IMAGE_UPLOAD_RATE_LIMITER: { limit } }, () =>
    post(member),
  ) as Promise<Response>);
  await error(paused, 503, "uploads_paused");
  expect(limit).not.toHaveBeenCalled();
  expect((await putProfile(member, active.id)).status).toBe(200);
  const visible = await get(active.id);
  expect(visible.status).toBe(200);
  await visible.body?.cancel();
  await expect(
    env.DB.prepare("SELECT detail FROM moderation_actions WHERE action = 'set_image_switch'").all(),
  ).resolves.toMatchObject({ results: [{ detail: '{"from":"open","to":"paused"}' }] });

  await change("hidden");
  await error(await post(member), 503, "uploads_paused");
  await error(await putProfile(member, pending.id), 503, "uploads_paused");
  const kept = await putProfile(member);
  expect(kept.status).toBe(200);
  expect(await kept.json()).toMatchObject({
    profile: { avatar: { kind: "preset", id: avatarPresets[0].id } },
  });
  expect(
    await env.DB.prepare("SELECT avatar_image FROM profiles WHERE account_id = ?")
      .bind(member)
      .first("avatar_image"),
  ).toBe(active.id);
  // キャッシュにない画像の配信を確かめる。
  const uncached = await image("active", member, Date.now());
  expect((await get(uncached.id)).status).toBe(404);
  expect((await putProfile(member, null)).status).toBe(200);
  await change("open");
  expect((await putProfile(member, pending.id)).status).toBe(200);
});

function preview(id: string, admin?: string) {
  return adminGet({ params: { id }, locals: { admin } } as Parameters<typeof adminGet>[0]);
}

test.each(["webp", "jpeg"] as const)(
  "管理者は退役した %s をキャッシュなしで読める",
  async (format) => {
    const retired = await image("retired", "avatar-admin-preview", 0, 1, format);
    expect((await preview(retired.id)).status).toBe(404);
    expect((await preview("unknown", "admin")).status).toBe(404);
    const response = await preview(retired.id, "admin");
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("Content-Type")).toBe(`image/${format}`);
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(response.headers.get("Content-Security-Policy")).toBe("default-src 'none'; sandbox");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(
      format === "jpeg" ? jpeg() : webp(vp8()),
    );
    await env.IMAGE_BUCKET.delete(retired.key);
    expect((await preview(retired.id, "admin")).status).toBe(404);
  },
);

test("30 日以内の未対応の「不適切なアイコン」の通報が指す退役画像は、退会した人のものを除いて残す", async () => {
  const now = 40 * 86_400_000;
  const deleted = "avatar-reported-deleted";
  const owner = "avatar-reported-owner";
  const keep = await image("retired", owner, 0, 1);
  const old = await image("retired", owner, 0, 1);
  const resolved = await image("retired", owner, 0, 1);
  const withdrawn = await image("retired", deleted, 0, 1);
  const otherReason = await image("retired", owner, 0, 1);
  const oldJpeg = await image("retired", owner, 0, 1, "jpeg");
  await env.DB.batch([
    env.DB.prepare("INSERT INTO deleted_accounts VALUES (?, ?)").bind(deleted, now),
    ...[keep, old, resolved, withdrawn, otherReason, oldJpeg].map(({ id }, index) =>
      env.DB.prepare(`
        INSERT INTO reports (id, reporter_id, target_kind, target_id, snapshot, reason, status, dedup_key, created_at, avatar_image)
        VALUES (?1, 'viewer', 'account', 'reported', '{}', ?4, ?2, ?1, ?3, ?1)
      `).bind(
        id,
        index === 2 ? "resolved" : "open",
        index === 1 || index === 5 ? now - 30 * 86_400_000 - 1 : now,
        index === 4 ? "harassment" : "inappropriate_avatar",
      ),
    ),
  ]);
  await sweepImages(avatarKind, env.DB, env.IMAGE_BUCKET, now);
  expect(await env.IMAGE_BUCKET.head(keep.key)).not.toBeNull();
  expect(
    await env.DB.prepare("SELECT id FROM avatar_images WHERE id = ?").bind(keep.id).first("id"),
  ).toBe(keep.id);
  for (const { id, key } of [old, resolved, withdrawn, otherReason, oldJpeg]) {
    expect(await env.IMAGE_BUCKET.head(key)).toBeNull();
    expect(
      await env.DB.prepare("SELECT id FROM avatar_images WHERE id = ?").bind(id).first(),
    ).toBeNull();
  }
});

test("管理者だけが退役したカバー画像を読める", async () => {
  const id = crypto.randomUUID();
  const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
  await env.DB.prepare(
    "INSERT INTO cover_images VALUES (?, 'cover-admin-preview', 'jpeg', 'retired', 0, 1)",
  )
    .bind(id)
    .run();
  await env.IMAGE_BUCKET.put(imageKey(coverKind, id, "jpeg"), bytes);
  const read = (admin?: string) =>
    adminCoverGet({ params: { id }, locals: { admin } } as Parameters<typeof adminCoverGet>[0]);
  expect((await read()).status).toBe(404);
  const response = await read("admin");
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(response.headers.get("Content-Type")).toBe("image/jpeg");
  expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes);
  await env.IMAGE_BUCKET.delete(imageKey(coverKind, id, "jpeg"));
});
