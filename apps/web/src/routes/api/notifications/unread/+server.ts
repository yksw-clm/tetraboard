import { env } from "cloudflare:workers";
import { json } from "@sveltejs/kit";
import { readUnread } from "#lib/server/notifications/header.ts";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = async ({ locals, cookies }) =>
  json(
    { unread: await readUnread(env.DB, locals.session?.accountId ?? null, cookies) },
    {
      headers: { "Cache-Control": "no-store" },
    },
  );
