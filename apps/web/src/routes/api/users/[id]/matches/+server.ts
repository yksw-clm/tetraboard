import { matchFilter } from "#lib/records/match-kind.ts";
import { env } from "cloudflare:workers";
import { clientAddress } from "@tetraboard/client-address";
import { error, json } from "@sveltejs/kit";
import { parseMatchCursor, readRecentMatches } from "#lib/server/account/mypage.ts";
import { findPublicPlayer } from "#lib/server/profile/public-player.ts";
import type { RequestHandler } from "./$types";

const headers = { "Cache-Control": "no-store" };

export const GET: RequestHandler = async ({ params, request, url, setHeaders }) => {
  const { success } = await env.PLAYERS_RATE_LIMITER.limit({
    key: `user-matches:${clientAddress(request) ?? "unknown"}`,
  });
  if (!success) {
    return new Response(null, { status: 429, headers: { ...headers, "Retry-After": "60" } });
  }
  setHeaders(headers);
  const player = await findPublicPlayer(env.DB, params.id);
  if (player.kind !== "player") error(404);
  const value = url.searchParams.get("before");
  const before = value === null ? undefined : parseMatchCursor(value);
  const filter = matchFilter(url.searchParams);
  if (
    before === null ||
    (url.searchParams.has("kind") && !filter.kind) ||
    (url.searchParams.has("game") && !filter.game)
  )
    error(400);
  return json(await readRecentMatches(env.DB, player.id, before, filter));
};
