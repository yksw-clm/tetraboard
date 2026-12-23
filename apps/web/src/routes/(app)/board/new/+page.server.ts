import { boardGame } from "#lib/board/topic.ts";
import { boardPagePosting } from "#lib/server/board/posting.ts";
import type { PageServerLoad } from "./$types";

export const load = (async ({ url, locals, parent, setHeaders }) => {
  setHeaders({ "X-Robots-Tag": "noindex" });
  const { account } = await parent();
  return {
    game: boardGame(url.searchParams.get("game")),
    posting: boardPagePosting(account.state, locals.session),
  };
}) satisfies PageServerLoad;
