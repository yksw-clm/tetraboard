import { env } from "cloudflare:workers";
import { clientAddress } from "@tetraboard/client-address";
import { loadPlayers } from "#lib/server/profile/players.ts";
import type { RequestHandler } from "./$types";

const headers = { "Cache-Control": "no-store" };

export const GET: RequestHandler = async ({ url, request }) => {
  const ids = url.searchParams.get("ids")?.split(",").filter(Boolean) ?? [];
  if (ids.length > 16) {
    return Response.json({ error: { code: "too_many_ids" } }, { status: 400, headers });
  }
  // 本人がいなくても引けるので、接続元ごとに数える（ADR 0062 決定 7）。
  const { success } = await env.PLAYERS_RATE_LIMITER.limit({
    key: `players:${clientAddress(request) ?? "unknown"}`,
  });
  if (!success) {
    // cloudflare.config.ts の period に合わせる。
    return new Response(null, { status: 429, headers: { ...headers, "Retry-After": "60" } });
  }
  return Response.json(Object.fromEntries(await loadPlayers(env.DB, ids)), { headers });
};
