import { error } from "@sveltejs/kit";
import { env } from "cloudflare:workers";
import { boardTopicNumber } from "#lib/board/topic.ts";
import { readBoardPosition } from "#lib/server/board/position.ts";
import { boardPagePosting } from "#lib/server/board/posting.ts";
import { getTopic } from "#lib/server/board/read.ts";
import type { PageServerLoad } from "./$types";

export const load = (async ({ params, locals, parent, setHeaders }) => {
  setHeaders({ "X-Robots-Tag": "noindex" });
  const number = boardTopicNumber(params.number);
  if (number === null) error(404);
  const now = Date.now();
  const result = await getTopic(env.DB, number, 0, locals.session?.accountId ?? null);
  if (!result) error(404);
  const { topic } = result;
  const [{ account }, position] = await Promise.all([
    parent(),
    topic.kind === "match" && topic.match ? readBoardPosition(env.DB, topic.match) : null,
  ]);
  return { ...result, now, position, posting: boardPagePosting(account.state, locals.session) };
}) satisfies PageServerLoad;
