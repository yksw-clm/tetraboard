import { env } from "cloudflare:workers";
import {
  imageContentType,
  imageIdPattern,
  imageKey,
  type ImageFormat,
  type ImageKind,
} from "#lib/images/kinds.ts";

const headers = { "Cache-Control": "no-store" };

export async function adminImageResponse(
  kind: ImageKind,
  id: string,
  admin: string | null | undefined,
): Promise<Response> {
  const notFound = () => new Response(null, { status: 404, headers });
  if (!admin || !imageIdPattern.test(id)) return notFound();
  const image = await env.DB.prepare(`SELECT format FROM ${kind.table} WHERE id = ?`)
    .bind(id)
    .first<{ format: ImageFormat }>();
  if (!image) return notFound();
  const object = await env.IMAGE_BUCKET.get(imageKey(kind, id, image.format));
  if (!object) return notFound();
  return new Response(object.body, {
    headers: {
      ...headers,
      "Content-Type": imageContentType(image.format),
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
}
