import { env } from "cloudflare:workers";
import { loadPlayers } from "#lib/server/profile/players.ts";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = async ({ url }) => {
  const ids = url.searchParams.get("ids")?.split(",").filter(Boolean) ?? [];
  const headers = { "Cache-Control": "no-store" };
  if (ids.length > 16)
    return Response.json({ error: { code: "too_many_ids" } }, { status: 400, headers });
  return Response.json(Object.fromEntries(await loadPlayers(env.DB, ids)), { headers });
};
