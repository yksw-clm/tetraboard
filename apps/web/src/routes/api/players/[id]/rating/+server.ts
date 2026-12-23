import { env } from "cloudflare:workers";
import { playersRateLimit } from "#lib/server/profile/players-rate-limit.ts";
import { readPublicPlayerRating } from "#lib/server/rating/ranking.ts";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = async ({ request, url, params }) => {
  const limited = await playersRateLimit(request);
  if (limited) return limited;
  const gameId = url.searchParams.get("game") ?? "";
  const rating = await readPublicPlayerRating(env.DB, gameId, params.id, Date.now());
  return Response.json(rating, { headers: { "Cache-Control": "no-store" } });
};
