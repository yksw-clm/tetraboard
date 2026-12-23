import { expect, test } from "vitest";
import { makePost, makeTopic } from "#lib/board/test-fixtures.ts";
import { discussionForumPostingJsonLd, jsonLdScript } from "./structured-data";

test("話題の題・本文・名前を安全に JSON-LD へ入れる", () => {
  const input = '</script><script>alert(1)</script><!--&"\u2028';
  const post = makePost(1);
  const author = { ...post.author, name: input };
  const topic = makeTopic({ author, replies: 1 });
  const data = discussionForumPostingJsonLd({
    origin: "https://example.test",
    topic,
    posts: [post, { ...makePost(3), body: input, author }],
    headline: input,
    text: input,
    listedAt: topic.createdAt,
  });
  const script = jsonLdScript(data);
  expect(script.match(/<\/script>/g)).toHaveLength(1);
  expect(script).not.toContain("<!--");
  expect(JSON.parse(script.slice('<script type="application/ld+json">'.length, -9))).toEqual({
    "@context": "https://schema.org",
    "@type": "DiscussionForumPosting",
    headline: input,
    url: "https://example.test/board/1",
    text: input,
    datePublished: new Date(topic.createdAt).toISOString(),
    author: { "@type": "Person", name: input },
    interactionStatistic: {
      "@type": "InteractionCounter",
      interactionType: "https://schema.org/CommentAction",
      userInteractionCount: 1,
    },
    comment: [
      {
        "@type": "Comment",
        text: input,
        datePublished: new Date(post.createdAt).toISOString(),
        author: { "@type": "Person", name: input },
      },
    ],
  });
});
