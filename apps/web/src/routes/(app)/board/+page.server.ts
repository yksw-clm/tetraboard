import { env } from "cloudflare:workers";
import { boardGame } from "#lib/board/topic.ts";
import { listTopics } from "#lib/server/board/read.ts";
import type { PageServerLoad } from "./$types";

export const load = (async ({ url, locals, setHeaders }) => {
  setHeaders({ "X-Robots-Tag": "noindex, follow" });
  const now = Date.now();
  const game = boardGame(url.searchParams.get("game"));
  const result = await listTopics(env.DB, now, game, null, 20, locals.session?.accountId ?? null);
  return { ...result, game, now };
}) satisfies PageServerLoad;
