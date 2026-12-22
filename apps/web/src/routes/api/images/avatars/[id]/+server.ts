import { env, waitUntil } from "cloudflare:workers";
import { logError } from "@tetraboard/error-log";
import { avatarContentType, avatarIdPattern, avatarKey } from "#lib/server/images/avatars.ts";
import { imagesVisible } from "#lib/server/images/switch.ts";
import type { ImageFormat } from "#lib/images/check.ts";
import type { RequestHandler } from "./$types";

const workerMaxAge = 300;
const maxAge = 3600;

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

export const GET: RequestHandler = async ({ params, request, url }) => {
  const { id } = params;
  if (!avatarIdPattern.test(id)) return notFound();

  const cache = globalThis.caches?.default;
  const cacheKey = new URL(`/api/images/avatars/${id}`, url.origin).href;
  const cached = await cache?.match(cacheKey);
  if (cached) {
    const date = Date.parse(cached.headers.get("Date") ?? "");
    if (Number.isFinite(date)) {
      const age = Math.max(0, Math.floor((Date.now() - date) / 1000));
      if (age < workerMaxAge) {
        const headers = new Headers(cached.headers);
        headers.set("Age", String(age));
        headers.set("Cache-Control", `public, max-age=${maxAge}`);
        return serve(request, new Response(cached.body, { headers }));
      }
    }
    void cached.body?.cancel();
  }

  const date = new Date();
  const image = await env.DB.prepare(`
    SELECT format FROM avatar_images image
    WHERE id = ? AND state = 'active' AND ${imagesVisible}
      AND NOT EXISTS (SELECT 1 FROM deleted_accounts WHERE account_id = image.account_id)
  `)
    .bind(id)
    .first<{ format: ImageFormat }>();
  if (!image) return notFound();

  const object = await env.IMAGE_BUCKET.get(avatarKey(id, image.format));
  if (!object) return notFound();
  const response = new Response(object.body, {
    headers: {
      "Content-Type": avatarContentType(image.format),
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      // ほかのサイトから画像の置き場として読まれないようにする。
      "Cross-Origin-Resource-Policy": "same-origin",
      "Cache-Control": `public, max-age=${maxAge}`,
      Date: date.toUTCString(),
      ETag: object.httpEtag,
    },
  });
  if (cache) {
    const cachedResponse = response.clone();
    cachedResponse.headers.set("Cache-Control", `public, max-age=${workerMaxAge}`);
    waitUntil(
      cache.put(cacheKey, cachedResponse).catch(() => {
        logError("background_failed", { entry: "avatar_cache" });
      }),
    );
  }
  return serve(request, response);
};
