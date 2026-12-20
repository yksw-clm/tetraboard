import { env } from "cloudflare:workers";
import { legacyMatchPath } from "#lib/server/replay/match.ts";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = async ({ params }) =>
  new Response(null, {
    status: 301,
    headers: {
      Location: await legacyMatchPath(env.DB, params.matchId),
      "X-Robots-Tag": "noindex",
    },
  });
