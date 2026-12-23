import { error } from "@sveltejs/kit";
import { env } from "cloudflare:workers";
import { boardTopicNumber, boardTopicTitle } from "#lib/board/topic.ts";
import { readBoardPosition } from "#lib/server/board/position.ts";
import { boardPostingState } from "#lib/server/board/posting.ts";
import { getTopic } from "#lib/server/board/read.ts";
import { discussionForumPostingJsonLd } from "#lib/seo/structured-data.ts";
import { boardTopicDescription, isBoardTopicIndexable } from "#lib/server/board/seo.ts";
import type { PageServerLoad } from "./$types";

export const load = (async ({ params, locals, setHeaders, url }) => {
  const number = boardTopicNumber(params.number);
  if (number === null) {
    setHeaders({ "X-Robots-Tag": "noindex" });
    error(404);
  }
  const now = Date.now();
  const result = await getTopic(env.DB, number, 0, locals.session?.accountId ?? null);
  if (!result) {
    setHeaders({ "X-Robots-Tag": "noindex" });
    error(404);
  }
  const { topic, posts, nextAfter, indexing } = result;
  const noindex = !isBoardTopicIndexable(indexing, now);
  if (noindex) setHeaders({ "X-Robots-Tag": "noindex" });
  const headline = boardTopicTitle(topic);
  const body = topic.deleted
    ? null
    : topic.kind === "tournament"
      ? (posts[0]?.body ?? null)
      : indexing.first_body;
  const description = boardTopicDescription(body);
  const jsonLd = noindex
    ? undefined
    : discussionForumPostingJsonLd({
        origin: url.origin,
        topic,
        posts,
        headline,
        text: topic.kind === "tournament" ? description : indexing.first_body!,
        listedAt: indexing.listed_at,
      });
  const [position, posting] = await Promise.all([
    topic.kind === "match" && topic.match ? readBoardPosition(env.DB, topic.match) : null,
    boardPostingState(env.DB, locals.session, now),
  ]);
  return {
    topic,
    posts,
    nextAfter,
    now,
    position,
    posting,
    noindex,
    headline,
    description,
    jsonLd,
  };
}) satisfies PageServerLoad;
