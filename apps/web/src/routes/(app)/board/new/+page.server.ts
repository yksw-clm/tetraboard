import { env } from "cloudflare:workers";
import { boardGame } from "#lib/board/topic.ts";
import { boardPostingState } from "#lib/server/board/posting.ts";
import type { PageServerLoad } from "./$types";

export const load = (async ({ url, locals, setHeaders }) => {
  setHeaders({ "X-Robots-Tag": "noindex" });
  return {
    game: boardGame(url.searchParams.get("game")),
    posting: await boardPostingState(env.DB, locals.session, Date.now()),
  };
}) satisfies PageServerLoad;
