import { env } from "cloudflare:workers";
import { loadPlayers } from "#lib/server/profile/players.ts";
import { playersRateLimit } from "#lib/server/profile/players-rate-limit.ts";
import type { RequestHandler } from "./$types";

const headers = { "Cache-Control": "no-store" };

export const GET: RequestHandler = async ({ url, request }) => {
  const ids = url.searchParams.get("ids")?.split(",").filter(Boolean) ?? [];
  if (ids.length > 16) {
    return Response.json({ error: { code: "too_many_ids" } }, { status: 400, headers });
  }
  const limited = await playersRateLimit(request);
  if (limited) return limited;
  return Response.json(Object.fromEntries(await loadPlayers(env.DB, ids)), { headers });
};
