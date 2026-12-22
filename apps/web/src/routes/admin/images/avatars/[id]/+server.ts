import { env } from "cloudflare:workers";
import { avatarContentType, avatarIdPattern, avatarKey } from "#lib/server/images/avatars.ts";
import type { ImageFormat } from "#lib/server/images/check.ts";
import type { RequestHandler } from "./$types";

const headers = { "Cache-Control": "no-store" };

export const GET: RequestHandler = async ({ locals, params }) => {
  const notFound = () => new Response(null, { status: 404, headers });
  if (!locals.admin) return notFound();
  const { id } = params;
  if (!avatarIdPattern.test(id)) return notFound();
  const image = await env.DB.prepare("SELECT format FROM avatar_images WHERE id = ?")
    .bind(id)
    .first<{ format: ImageFormat }>();
  if (!image) return notFound();
  const object = await env.IMAGE_BUCKET.get(avatarKey(id, image.format));
  if (!object) return notFound();
  return new Response(object.body, {
    headers: {
      ...headers,
      "Content-Type": avatarContentType(image.format),
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
};
