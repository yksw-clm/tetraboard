import { logError } from "@tetraboard/error-log";
import { env } from "cloudflare:workers";
import { subscriptionResponse } from "#lib/server/push/subscription.ts";
import type { RequestHandler } from "./$types";

export const PUT: RequestHandler = async ({ request, locals }) => {
  try {
    return await subscriptionResponse(request, {
      db: env.DB,
      ownerId: locals.session?.accountId,
      publicKey: env.VAPID_PUBLIC_KEY,
      limiter: env.PUSH_RATE_LIMITER,
      now: Date.now,
    });
  } catch {
    logError("unexpected_error", { entry: "subscriptionResponse", status: 500 });
    return new Response(null, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
};

export const DELETE = PUT;

export const fallback: RequestHandler = () =>
  new Response(null, {
    status: env.VAPID_PUBLIC_KEY ? 405 : 404,
    headers: {
      "Cache-Control": "no-store",
      ...(env.VAPID_PUBLIC_KEY ? { Allow: "PUT, DELETE" } : {}),
    },
  });
