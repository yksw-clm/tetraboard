import { env, waitUntil } from "cloudflare:workers";
import { logError } from "@tetraboard/error-log";
import {
  imageContentType,
  imageIdPattern,
  imageKey,
  type ImageKind,
  type ImageFormat,
} from "#lib/images/kinds.ts";
import { premiumUntilSql } from "#lib/server/premium/entitlement.ts";
import { imagesVisible } from "#lib/server/images/switch.ts";
import type { RequestEvent } from "@sveltejs/kit";

const workerMaxAge = 300;
const maxAge = 3600;
const premiumUntilHeader = "X-Image-Premium-Until";

// 資格のある種類では、ブラウザーにも資格の残りの時間より長く持たせない。
function browserMaxAge(premiumUntil: number | null, now: number) {
  if (premiumUntil === null || !Number.isFinite(premiumUntil)) return maxAge;
  return Math.max(0, Math.min(maxAge, Math.floor((premiumUntil - now) / 1000)));
}

function notFound() {
  return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
}

function matchesEtag(request: Request, etag: string) {
  return request.headers
    .get("If-None-Match")
    ?.split(",")
    .some((value) => {
      const tag = value.trim().replace(/^W\//, "");
      return tag === "*" || tag === etag;
    });
}

function serve(request: Request, response: Response) {
  if (!matchesEtag(request, response.headers.get("ETag")!)) return response;
  void response.body?.cancel();
  return new Response(null, { status: 304, headers: response.headers });
}

export async function serveImage(kind: ImageKind, { params, request, url }: RequestEvent) {
  const { id } = params;
  if (!id || !imageIdPattern.test(id)) return notFound();

  const now = Date.now();
  const cache = globalThis.caches?.default;
  const cacheKey = new URL(`/api/images/${kind.prefix}/${id}`, url.origin).href;
  const cached = await cache?.match(cacheKey);
  if (cached) {
    const date = Date.parse(cached.headers.get("Date") ?? "");
    const premiumUntil = Number(cached.headers.get(premiumUntilHeader));
    if (Number.isFinite(date) && (!kind.requiresPremium || premiumUntil > now)) {
      const age = Math.max(0, Math.floor((now - date) / 1000));
      if (age < workerMaxAge) {
        const headers = new Headers(cached.headers);
        headers.delete(premiumUntilHeader);
        headers.set("Age", String(age));
        headers.set(
          "Cache-Control",
          `public, max-age=${browserMaxAge(kind.requiresPremium ? premiumUntil : null, now)}`,
        );
        return serve(request, new Response(cached.body, { headers }));
      }
    }
    void cached.body?.cancel();
  }

  const date = new Date(now);
  const image = await env.DB.prepare(`
    SELECT format, ${kind.requiresPremium ? premiumUntilSql("image.account_id") : "NULL"} AS premium_until
    FROM ${kind.table} image
    WHERE id = ?1 AND state = 'active' AND ${imagesVisible}
      AND NOT EXISTS (SELECT 1 FROM deleted_accounts WHERE account_id = image.account_id)
    ${kind.requiresPremium ? "AND premium_until > ?2" : ""}
  `)
    .bind(...(kind.requiresPremium ? [id, now] : [id]))
    .first<{ format: ImageFormat; premium_until: number | null }>();
  if (!image) return notFound();

  const object = await env.IMAGE_BUCKET.get(imageKey(kind, id, image.format));
  if (!object) return notFound();
  const response = new Response(object.body, {
    headers: {
      "Content-Type": imageContentType(image.format),
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      // ほかのサイトから画像の置き場として読まれないようにする。
      "Cross-Origin-Resource-Policy": "same-origin",
      "Cache-Control": `public, max-age=${browserMaxAge(image.premium_until, now)}`,
      Date: date.toUTCString(),
      ETag: object.httpEtag,
    },
  });
  if (cache) {
    const cachedResponse = response.clone();
    cachedResponse.headers.set("Cache-Control", `public, max-age=${workerMaxAge}`);
    // キャッシュにあっても、読み出した Premium の期限を過ぎたら D1 を確認する。
    if (image.premium_until !== null) {
      cachedResponse.headers.set(premiumUntilHeader, String(image.premium_until));
    }
    waitUntil(
      cache.put(cacheKey, cachedResponse).catch(() => {
        logError("background_failed", { entry: `${kind.name}_cache` });
      }),
    );
  }
  return serve(request, response);
}
