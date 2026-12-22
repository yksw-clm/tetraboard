import { env } from "cloudflare:workers";
import { guestResponse } from "#lib/server/account/guest.ts";
import type { RequestHandler } from "./$types";

export const POST: RequestHandler = ({ locals, request }) =>
  guestResponse(request, locals.session, {
    db: env.DB,
    limiter: env.GUEST_RATE_LIMITER,
    now: Date.now(),
    usage: env.USAGE_EVENTS,
  });
