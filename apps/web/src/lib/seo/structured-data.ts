import type { BoardPost, BoardTopic } from "#lib/board/types.ts";
import { rulesPath } from "#lib/how-to-play/pages.ts";
import type { LobbyGame } from "#lib/lobby/catalog.ts";

export const rulesBreadcrumbName = "ルールと遊び方";

export function websiteJsonLd(origin: string) {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: "TetraBoard",
    url: `${origin}/`,
  };
}

export function rulesBreadcrumbJsonLd(origin: string, game: LobbyGame) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { name: game.name, item: `${origin}/games/${game.id}` },
      { name: rulesBreadcrumbName, item: `${origin}${rulesPath(game.id)}` },
    ].map((item, index) => ({ "@type": "ListItem", position: index + 1, ...item })),
  };
}

export function jsonLdScript(value: object) {
  const json = JSON.stringify(value).replaceAll("<", "\\u003c");
  return `<script type="application/ld+json">${json}</script>`;
}

export function discussionForumPostingJsonLd({
  origin,
  topic,
  posts,
  headline,
  text,
  listedAt,
}: {
  origin: string;
  topic: BoardTopic;
  posts: BoardPost[];
  headline: string;
  text: string;
  listedAt: number;
}) {
  const tournament = topic.kind === "tournament";
  return {
    "@context": "https://schema.org",
    "@type": "DiscussionForumPosting",
    headline,
    url: `${origin}/board/${topic.number}`,
    text,
    datePublished: new Date(tournament ? listedAt : topic.createdAt).toISOString(),
    author: tournament
      ? { "@type": "Organization", name: "TetraBoard", url: `${origin}/` }
      : { "@type": "Person", name: topic.author!.name },
    interactionStatistic: {
      "@type": "InteractionCounter",
      interactionType: "https://schema.org/CommentAction",
      userInteractionCount: topic.replies,
    },
    comment: posts
      .filter(({ seq }) => tournament || seq !== 1)
      .map((post) => ({
        "@type": "Comment",
        text: post.body,
        datePublished: new Date(post.createdAt).toISOString(),
        author: { "@type": "Person", name: post.author.name },
      })),
  };
}
