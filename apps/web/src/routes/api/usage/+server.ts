import { env } from "cloudflare:workers";
import { usageResponse } from "#lib/server/usage/http.ts";
import type { RequestHandler } from "./$types";

export const POST: RequestHandler = ({ request }) =>
  usageResponse(request, {
    usage: env.USAGE_EVENTS,
    limiter: env.USAGE_RATE_LIMITER,
    visitLimiter: env.USAGE_VISIT_RATE_LIMITER,
    now: Date.now(),
  });
