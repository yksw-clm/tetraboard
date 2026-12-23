import { env } from "cloudflare:workers";
import { json } from "@sveltejs/kit";
import { notificationSettings } from "#lib/notifications/types.ts";
import { updateNotificationSetting } from "#lib/server/notifications/settings.ts";
import { readBody } from "#lib/server/read-body.ts";
import type { RequestHandler } from "./$types";

export const PUT: RequestHandler = async ({ locals, request }) => {
  const headers = { "Cache-Control": "no-store" };
  if (!locals.session) return json({ error: "unauthenticated" }, { status: 401, headers });
  const body = await readBody(request, false);
  const setting = notificationSettings.find((key) => key === body?.setting);
  const enabled = body?.enabled;
  if (!setting || typeof enabled !== "boolean")
    return json({ error: "invalid_request" }, { status: 400, headers });
  if (!(await updateNotificationSetting(env.DB, locals.session.accountId, setting, enabled)))
    return json({ error: "forbidden" }, { status: 403, headers });
  return new Response(null, { status: 204, headers });
};
