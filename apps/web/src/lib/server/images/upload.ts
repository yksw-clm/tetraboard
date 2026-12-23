import { env, waitUntil } from "cloudflare:workers";
import { clientAddress } from "@tetraboard/client-address";
import { logError } from "@tetraboard/error-log";
import {
  imageContentType,
  imageKey,
  imageUploadWindow,
  type ImageKind,
} from "#lib/images/kinds.ts";
import { isPremium, premiumUntilSql } from "#lib/server/premium/entitlement.ts";
import { imageUploadsOpen } from "#lib/server/images/switch.ts";
import { checkImage } from "#lib/images/check.ts";
import { sweepImages } from "#lib/server/images/sweep.ts";
import { allowsOrigin } from "#lib/server/origin.ts";
import { readBodyBytes } from "#lib/server/read-body.ts";
import type { RequestEvent } from "@sveltejs/kit";

const headers = { "Cache-Control": "no-store" };

function failure(code: string, status: number, retryAfter?: number) {
  return Response.json(
    { error: { code } },
    {
      status,
      headers:
        retryAfter === undefined ? headers : { ...headers, "Retry-After": String(retryAfter) },
    },
  );
}

export async function uploadImage(kind: ImageKind, { locals, request, url }: RequestEvent) {
  const uploadedOnly = kind.hasLegacy ? "AND origin = 'upload'" : "";
  if (env[kind.binding] !== "open") return new Response(null, { status: 404, headers });
  if (!allowsOrigin(request, url)) return failure("forbidden", 403);
  if (!locals.session) return failure("unauthorized", 401);
  if (locals.session.suspension) return failure("account_suspended", 403);
  const { DB: db, IMAGE_BUCKET: bucket } = env;
  const account = await db
    .prepare(`
    SELECT a.id, ${kind.requiresPremium ? premiumUntilSql("a.id") : "NULL"} AS premium_until, ${imageUploadsOpen} AS uploads_open, EXISTS (SELECT 1 FROM account_identities WHERE account_id = a.id) AS member
    FROM accounts a
    WHERE a.id = COALESCE(
      (SELECT target_account_id FROM account_merges WHERE source_account_id = ?1), ?1
    )
  `)
    .bind(locals.session.accountId)
    .first<{ id: string; member: number; uploads_open: number; premium_until: number | null }>();
  if (!account) return failure("unauthorized", 401);
  if (!account.member) return failure("image_requires_login", 403);

  if (kind.requiresPremium && !isPremium(account.premium_until, Date.now())) {
    return failure("premium_required", 403);
  }
  if (!account.uploads_open) return failure("uploads_paused", 503);

  const { success } = await env.IMAGE_UPLOAD_RATE_LIMITER.limit({
    key: `${kind.name}-upload:${clientAddress(request) ?? "unknown"}`,
  });
  if (!success) return failure("rate_limited", 429, 60);

  const bytes = await readBodyBytes(request, kind.maxBytes);
  if (bytes === "too_large") return failure("too_large", 413);
  const image = bytes && checkImage(bytes, kind.size, kind.formats);
  if (!image) return failure("invalid_image", 400);

  const id = crypto.randomUUID();
  const now = Date.now();
  const windowStart = now - imageUploadWindow;
  const { format } = image;
  const inserted = await db
    .prepare(`
    INSERT INTO ${kind.table} (id, account_id, format, state, created_at)
    SELECT ?1, ?2, ?3, 'pending', ?4
    WHERE NOT EXISTS (SELECT 1 FROM deleted_accounts WHERE account_id = ?2)
      AND ${imageUploadsOpen}
      ${kind.requiresPremium ? `AND ${premiumUntilSql("?2")} > ?4` : ""}
      AND (SELECT COUNT(*) FROM ${kind.table} WHERE account_id = ?2 ${uploadedOnly} AND created_at > ?5) < ?6
  `)
    .bind(id, account.id, format, now, windowStart, kind.uploadLimit)
    .run();
  if (!inserted.meta.changes) {
    const row = await db
      .prepare(`
      SELECT MIN(created_at) AS oldest,
        ${kind.requiresPremium ? premiumUntilSql("?1") : "NULL"} AS premium_until, ${imageUploadsOpen} AS uploads_open,
        EXISTS (SELECT 1 FROM deleted_accounts WHERE account_id = ?1) AS deleted
      FROM ${kind.table} WHERE account_id = ?1 ${uploadedOnly} AND created_at > ?2
    `)
      .bind(account.id, windowStart)
      .first<{
        oldest: number | null;
        deleted: number;
        uploads_open: number;
        premium_until: number | null;
      }>();
    if (row?.deleted) return failure("unauthorized", 401);
    if (kind.requiresPremium && !isPremium(row?.premium_until ?? null, Date.now())) {
      return failure("premium_required", 403);
    }
    if (!row?.uploads_open) return failure("uploads_paused", 503);
    const retry = Math.ceil(((row?.oldest ?? windowStart) - windowStart) / 1000);
    return failure("image_limit", 429, Math.max(1, retry));
  }

  const key = imageKey(kind, id, format);
  try {
    await bucket.put(key, bytes, { httpMetadata: { contentType: imageContentType(format) } });
  } catch {
    await db.prepare(`DELETE FROM ${kind.table} WHERE id = ? AND state = 'pending'`).bind(id).run();
    return failure("image_unavailable", 503);
  }

  // 書き込みの間に退会が済んでいたら、遅れて置いた画像も消す。
  const pending = await db
    .prepare(`SELECT 1 FROM ${kind.table} WHERE id = ? AND state = 'pending'`)
    .bind(id)
    .first();
  if (!pending) {
    try {
      await bucket.delete(key);
    } catch {
      await db
        .prepare(`
        INSERT INTO ${kind.table} (id, account_id, format, state, created_at, retired_at)
        VALUES (?, ?, ?, 'retired', ?, ?) ON CONFLICT(id) DO NOTHING
      `)
        .bind(id, account.id, format, now, Date.now())
        .run();
    }
    return failure("unauthorized", 401);
  }

  waitUntil(
    sweepImages(kind, db, bucket, now).catch(() => {
      logError("background_failed", { entry: `${kind.name}_sweep` });
    }),
  );
  return Response.json({ id }, { status: 201, headers });
}
