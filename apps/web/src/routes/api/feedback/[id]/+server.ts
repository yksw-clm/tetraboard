import { env } from "cloudflare:workers";
import { commentResponse } from "#lib/server/feedback/http.ts";
import type { RequestHandler } from "./$types";

export const PATCH: RequestHandler = ({ locals, params, request }) =>
  commentResponse(request, locals.session, params.id, {
    db: env.DB,
    limiter: env.FEEDBACK_RATE_LIMITER,
    now: Date.now,
  });
