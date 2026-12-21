import { env } from "cloudflare:workers";
import { feedbackResponse } from "#lib/server/feedback/http.ts";
import type { RequestHandler } from "./$types";

export const POST: RequestHandler = ({ locals, request }) =>
  feedbackResponse(request, locals.session, {
    db: env.DB,
    limiter: env.FEEDBACK_RATE_LIMITER,
    now: Date.now,
    newId: () => crypto.randomUUID(),
  });
