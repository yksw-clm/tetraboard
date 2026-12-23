import { env, withEnv } from "cloudflare:workers";
import { expect, test, vi } from "vitest";
import { coverKind, imageKey, imageUploadWindow } from "#lib/images/kinds.ts";
import { avatarPresets } from "#lib/profile/avatars.ts";
import { handle as handleRequest } from "../../../hooks.server";
import { POST } from "../../../routes/api/account/images/covers/+server";
import { PUT } from "../../../routes/api/account/profile/+server";
import { GET } from "../../../routes/api/images/covers/[id]/+server";
import { avatarKind } from "#lib/images/kinds.ts";
import { deleteAccountImages, retireOrphanImages, sweepImages, sweepStatement } from "./sweep";
import { coverJpeg, coverWebp, png } from "./test-image";

async function member(accountId: string, premium: boolean) {
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts VALUES (?, 0)").bind(accountId),
    env.DB.prepare("INSERT INTO account_identities VALUES ('google', ?, ?, 0)").bind(
      accountId,
      accountId,
    ),
    ...(premium
      ? [
          env.DB.prepare(`
      INSERT INTO premium_subscriptions (subscription_id, account_id, status, plan,
        current_period_start, current_period_end, cancel_at_period_end, updated_at)
      VALUES (?, ?, 'active', 'month', ?, ?, 1, 0)
    `).bind(accountId, accountId, now, now + 600_000),
        ]
      : []),
  ]);
}

function upload(accountId: string, body = coverWebp()) {
  const url = new URL("https://example.com/api/account/images/covers");
  const request = new Request(url, {
    method: "POST",
    headers: { Origin: url.origin, "CF-Connecting-IP": "192.0.2.127" },
    body,
  });
  return POST({ request, url, locals: { session: { accountId } } } as Parameters<typeof POST>[0]);
}

function choose(accountId: string, cover?: string | null, handle: string | null = null) {
  const url = new URL("https://example.com/api/account/profile");
  const request = new Request(url, {
    method: "PUT",
    headers: { Origin: url.origin, "Content-Type": "application/json" },
    body: JSON.stringify({ name: "すずめ", avatar: avatarPresets[0].id, cover, handle }),
  });
  return PUT({ request, url, locals: { session: { accountId } } } as Parameters<typeof PUT>[0]);
}

function read(id: string) {
  const url = new URL(`https://example.com/api/images/covers/${id}`);
  const event = {
    request: new Request(url, { headers: { Cookie: "__Host-session=invalid" } }),
    url,
    params: { id },
    locals: {},
    route: { id: "/api/images/covers/[id]" },
  } as Parameters<typeof GET>[0];
  return handleRequest({ event, resolve: async () => GET(event) });
}

async function uploaded(response: Response) {
  expect(response.status).toBe(201);
  return (await response.json<{ id: string }>()).id;
}

function state(id: string) {
  return env.DB.prepare("SELECT state FROM cover_images WHERE id = ?").bind(id).first("state");
}

test("カバーの受付と Premium を確かめ、PNG、寸法違い、Exif を断る", async () => {
  await member("cover-validation", true);
  await member("cover-free", false);
  const closed = await (withEnv({ ...env, COVER_UPLOADS: "closed" }, () =>
    upload("cover-validation"),
  ) as Promise<Response>);
  expect(closed.status).toBe(404);
  const free = await upload("cover-free");
  expect(free.status).toBe(403);
  expect(await free.json()).toEqual({ error: { code: "premium_required" } });

  for (const body of [png(coverKind.size), coverJpeg({ width: 256 }), coverJpeg({ exif: true })]) {
    const response = await upload("cover-validation", body);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: { code: "invalid_image" } });
  }
});

test("WebP と JPEG を上げ、選択と片付けを行い、Premium 切れのときは配信と選択を止める", async () => {
  const account = "cover-selection";
  await member(account, true);
  const webp = await uploaded(await upload(account));
  const jpeg = await uploaded(await upload(account, coverJpeg()));
  expect(await state(webp)).toBe("pending");
  expect(await state(jpeg)).toBe("pending");
  expect((await choose(account, webp)).status).toBe(200);
  expect(await state(webp)).toBe("active");
  expect((await choose(account)).status).toBe(200);
  expect(await state(webp)).toBe("active");
  await env.DB.prepare("UPDATE cover_images SET created_at = ? WHERE id = ?")
    .bind(Date.now() - imageUploadWindow - 1, webp)
    .run();
  expect((await choose(account, jpeg, "cover_tester")).status).toBe(200);
  expect(await state(jpeg)).toBe("active");
  await vi.waitFor(async () => {
    expect(await state(webp)).toBeNull();
    expect(await env.IMAGE_BUCKET.head(imageKey(coverKind, webp, "webp"))).toBeNull();
  });

  // ここから先は時刻を固定し、CI の遅さに左右されないようにする。
  const now = Date.now();
  const expires = now + 10_000;
  const time = vi.spyOn(Date, "now").mockReturnValue(now);
  try {
    await env.DB.prepare(
      "UPDATE premium_subscriptions SET current_period_end = ? WHERE account_id = ?",
    )
      .bind(expires, account)
      .run();
    const served = await read(jpeg);
    expect(served.status).toBe(200);
    expect(served.headers.get("Content-Type")).toBe("image/jpeg");
    // ブラウザーには、資格の残りの時間より長く持たせない。
    expect(served.headers.get("Cache-Control")).toBe("public, max-age=10");
    expect(served.headers.has("Set-Cookie")).toBe(false);
    expect(new Uint8Array(await served.arrayBuffer())).toEqual(coverJpeg());
    await vi.waitFor(async () => {
      const cached = await caches.default.match(`https://example.com/api/images/covers/${jpeg}`);
      expect(cached?.status).toBe(200);
      await cached?.body?.cancel();
    });
    time.mockReturnValue(expires);
    expect((await read(jpeg)).status).toBe(404);
    const refused = await choose(account, jpeg);
    expect(refused.status).toBe(403);
    expect(await refused.json()).toEqual({ error: { code: "premium_required" } });
    expect(await state(jpeg)).toBe("active");
    // 資格が切れていても、外すことはできる。
    expect((await choose(account, null)).status).toBe(200);
    expect(await state(jpeg)).toBe("retired");
  } finally {
    time.mockRestore();
  }
});

test("退会のときは、その人の行と、前に退役させ損ねた退会した人の行を状態によらず消す", async () => {
  const now = 10 * 86_400_000;
  const deleted = "cover-deleted-owner";
  const earlier = "cover-deleted-earlier";
  const rows = (
    [
      [deleted, "active"],
      [deleted, "pending"],
      [deleted, "retired"],
      [earlier, "active"],
    ] as const
  ).map(([owner, rowState], index) => ({ id: `cover-deleted-${index}`, owner, rowState }));
  await env.DB.batch([
    env.DB.prepare("INSERT INTO deleted_accounts VALUES (?, ?)").bind(deleted, now),
    env.DB.prepare("INSERT INTO deleted_accounts VALUES (?, ?)").bind(earlier, 0),
    ...rows.map(({ id, owner, rowState }) =>
      env.DB.prepare(
        "INSERT INTO cover_images (id, account_id, format, state, created_at) VALUES (?, ?, 'jpeg', ?, ?)",
      ).bind(id, owner, rowState, now),
    ),
  ]);
  await Promise.all(
    rows.map(({ id }) => env.IMAGE_BUCKET.put(imageKey(coverKind, id, "jpeg"), coverJpeg())),
  );
  // ふだんの片付けは、退役していない行には触れない。
  await sweepImages(coverKind, env.DB, env.IMAGE_BUCKET, now);
  expect(await state(rows[0]!.id)).toBe("active");

  await deleteAccountImages(env.DB, env.IMAGE_BUCKET, [deleted], now);
  await retireOrphanImages(env.DB, now);
  await sweepImages(coverKind, env.DB, env.IMAGE_BUCKET, now);
  for (const { id } of rows) {
    expect(await state(id)).toBeNull();
    expect(await env.IMAGE_BUCKET.head(imageKey(coverKind, id, "jpeg"))).toBeNull();
  }
});

test.each([avatarKind, coverKind])(
  "ふだんの片付け（$name）は、表をすべて読まない",
  async (kind) => {
    const explain = {
      prepare: (sql: string) => env.DB.prepare(`EXPLAIN QUERY PLAN ${sql}`),
    } as D1Database;
    const { results } = await sweepStatement(kind, explain, 0).all<{ detail: string }>();
    const plan = results.map(({ detail }) => detail);
    expect(plan.join("\n")).toContain(
      `USING INDEX ${kind.table.replace("_images", "")}_images_state`,
    );
    // 主キーで引く行は除き、表をそのまま読む行がないこと。
    expect(plan.filter((line) => /^SCAN image\b/.test(line) && !line.includes("USING"))).toEqual(
      [],
    );
  },
);
