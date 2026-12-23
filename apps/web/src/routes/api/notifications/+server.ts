import { env } from "cloudflare:workers";
import { json } from "@sveltejs/kit";
import { listNotifications } from "#lib/server/notifications/list.ts";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = async ({ locals, cookies }) =>
  json(await listNotifications(env.DB, locals.session?.accountId ?? null, cookies), {
    headers: { "Cache-Control": "no-store" },
  });
