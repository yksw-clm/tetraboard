import { env } from "cloudflare:workers";
import { error, json } from "@sveltejs/kit";
import { ratingSystem } from "#lib/rating/open-games.ts";
import { readRatedStanding } from "#lib/server/rating/ranking.ts";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = async ({ locals, params, url, setHeaders }) => {
  setHeaders({ "Cache-Control": "no-store" });
  if (!locals.session) error(401);
  if (!ratingSystem(params.gameId)) error(404);
  const raw = url.searchParams.get("games");
  const games = Number(raw);
  if (raw === null || !/^\d+$/.test(raw) || !Number.isSafeInteger(games) || games < 1) error(400);
  return json(await readRatedStanding(env.DB, params.gameId, locals.session.accountId, games));
};
