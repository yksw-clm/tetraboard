import { env } from "cloudflare:workers";
import { error, json } from "@sveltejs/kit";
import { readBadgeNotice } from "#lib/server/badges/notice.ts";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = async ({ locals, params, setHeaders }) => {
  setHeaders({ "Cache-Control": "no-store" });
  if (!locals.session) error(401);
  return json(
    (await readBadgeNotice(env.DB, locals.session.accountId, params.roomId)) ?? { badges: [] },
  );
};
