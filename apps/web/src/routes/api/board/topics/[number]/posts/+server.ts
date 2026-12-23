import { env } from "cloudflare:workers";
import { replyResponse } from "#lib/server/board/http.ts";
import type { RequestHandler } from "./$types";

export const POST: RequestHandler = ({ request, url, locals, params }) =>
  replyResponse(request, url, params.number, locals.session, {
    db: env.DB,
    now: Date.now,
    newId: () => crypto.randomUUID(),
  });
