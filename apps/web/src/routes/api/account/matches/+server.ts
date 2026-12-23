import { matchFilter } from "#lib/records/match-kind.ts";
import { env } from "cloudflare:workers";
import { error, json } from "@sveltejs/kit";
import { parseMatchCursor, readRecentMatches } from "#lib/server/account/mypage.ts";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = async ({ locals, url, setHeaders }) => {
  setHeaders({ "Cache-Control": "no-store" });
  if (!locals.session) error(401);
  const value = url.searchParams.get("before");
  const before = value === null ? undefined : parseMatchCursor(value);
  const filter = matchFilter(url.searchParams);
  if (
    before === null ||
    (url.searchParams.has("kind") && !filter.kind) ||
    (url.searchParams.has("game") && !filter.game)
  )
    error(400);
  return json(await readRecentMatches(env.DB, locals.session.accountId, before, filter));
};
