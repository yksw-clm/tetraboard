import { env } from "cloudflare:workers";
import { json } from "@sveltejs/kit";
import { markNotificationsSeen } from "#lib/server/notifications/seen.ts";
import { readBody } from "#lib/server/read-body.ts";
import type { RequestHandler } from "./$types";

export const POST: RequestHandler = async ({ locals, cookies, request }) => {
  const headers = { "Cache-Control": "no-store" };
  const through = (await readBody(request, false))?.through;
  if (typeof through !== "number" || !Number.isSafeInteger(through) || through < 0)
    return json({ error: "invalid_request" }, { status: 400, headers });
  await markNotificationsSeen(env.DB, locals.session?.accountId ?? null, cookies, through);
  return new Response(null, { status: 204, headers });
};
