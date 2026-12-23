import { env } from "cloudflare:workers";
import { expect, test } from "vitest";
import { lobbyTopics } from "./read";

const now = 9_000_000_000_000;

function topic(id: number, sortAt: number, livePosts: number, kind = "free") {
  const tournament = kind === "tournament";
  return env.DB.prepare(`
    INSERT INTO board_topics (id, kind, game_id, title, author_account_id, request_id,
      tournament_id, created_at, listed_at, sort_at, live_posts, empty_until)
    VALUES (?1, ?2, 'four-shogi', ?3, ?4, ?5, ?6, ?7, ?7, ?7, ?8, ?9)
  `).bind(
    id,
    kind,
    tournament ? null : `話題 ${id}`,
    tournament ? null : "lobby-author",
    tournament ? null : `lobby-${id}`,
    tournament ? `lobby-tournament-${id}` : null,
    sortAt,
    livePosts,
    tournament ? sortAt + 1 : null,
  );
}

test("ロビーには書き込みのある話題だけを新しく動いた順に 3 つ出し、大会の回を結ぶ", async () => {
  await env.DB.batch([
    env.DB.prepare(`
      INSERT INTO tournaments (id, number, game_id, kind, starts_at, ends_at, settings, created_at)
      VALUES ('lobby-tournament-9002', 52, 'four-shogi', 'weekly', ?1, ?2, '{}', ?1)
    `).bind(now - 10_000, now - 5_000),
    topic(9001, now - 1, 0, "tournament"),
    topic(9002, now - 2, 2, "tournament"),
    topic(9003, now - 3, 0),
    topic(9004, now - 4, 1),
    topic(9005, now - 5, 3),
    topic(9006, now - 6, 1),
    topic(9007, now + 1, 1),
  ]);

  const topics = await lobbyTopics(env.DB, now, null);
  expect(topics.map(({ number }) => number)).toEqual([9002, 9004, 9005]);
  expect(topics[0]!.tournament).toEqual({
    number: 52,
    startsAt: now - 10_000,
    endsAt: now - 5_000,
    cancelled: false,
  });
  expect(topics[1]!.tournament).toBeNull();
});
