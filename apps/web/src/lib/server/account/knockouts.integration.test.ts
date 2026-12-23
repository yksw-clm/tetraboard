import { countKnockouts } from "@tetraboard/four-shogi";
import { knockoutKifu } from "../../../../../../packages/four-shogi/test/knockout-kifu.ts";
import { env } from "cloudflare:workers";
import { expect, inject, test } from "vitest";

test("四人将棋のシングルスの棋譜から全席の撃破を埋め、保存済みの値を残す", async () => {
  const valid = JSON.stringify([
    { type: "started" },
    {
      type: "played",
      seat: 1,
      eliminated: [
        { seat: 0, reason: "checkmate" },
        { seat: 1, reason: "checkmate" },
        { seat: 2, reason: "checkmate" },
        { seat: 3, reason: "no_legal_actions" },
      ],
    },
    { type: "forfeited", seat: 3, eliminated: [{ seat: 1, reason: "checkmate" }] },
  ]);
  const played = knockoutKifu();
  const counted = countKnockouts(played.events);
  expect(counted).toEqual([1, 0, 0, 0]);
  const cases = [
    { id: "played", game: played.gameId, events: JSON.stringify(played.events), expected: counted },
    {
      id: "repeated-checkmate",
      game: "four-shogi",
      events: JSON.stringify([
        { type: "started" },
        ...Array.from({ length: 4 }, () => ({
          type: "played",
          seat: 2,
          eliminated: [{ seat: 1, reason: "checkmate" }],
        })),
      ]),
      expected: [0, 0, 4, 0],
    },
    { id: "singles", game: "four-shogi", events: valid, expected: [0, 2, 0, 0] },
    { id: "doubles", game: "four-shogi", events: valid },
    { id: "other-game", game: "four-reversi", events: valid },
    { id: "broken", game: "four-shogi", events: valid.slice(0, -1) },
    { id: "unstarted", game: "four-shogi", events: '[{"type":"played"}]' },
    {
      id: "no-knockouts",
      game: "four-shogi",
      events: '[{"type":"started"}]',
      expected: [0, 0, 0, 0],
    },
  ];
  await env.DB.batch(
    cases.flatMap(({ id, game, events }) => [
      env.DB.prepare(`
        INSERT INTO matches (id, public_id, game_id, rules_version, settings, seat_count, started_at, ended_at, outcome_detail)
        VALUES (?, ?, ?, 1, '{}', 4, 10, 20, '{}')
      `).bind(id, `public-${id}`, game),
      env.DB.prepare("INSERT INTO match_events (match_id, events) VALUES (?, ?)").bind(id, events),
      ...Array.from({ length: 4 }, (_, seat) =>
        env.DB.prepare(`
          INSERT INTO match_players (match_id, seat, kind, account_id, rank, team, ended_at)
          VALUES (?, ?, 'human', 'test', 1, ?, 20)
        `).bind(id, seat, id === "doubles" ? seat % 2 : null),
      ),
    ]),
  );
  const migration = inject("migrations").find(
    ({ name }) => name === "0042_match_players_knockouts.sql",
  );
  const update = migration?.queries.find((query) => query.startsWith("WITH singles_events"));
  expect(update).toBeDefined();
  await env.DB.prepare(update!).run();
  for (const { id, expected } of cases) {
    const { results } = await env.DB.prepare(
      "SELECT knockouts FROM match_players WHERE match_id = ? ORDER BY seat",
    )
      .bind(id)
      .all<{ knockouts: number | null }>();
    expect(results.map(({ knockouts }) => knockouts)).toEqual(expected ?? [null, null, null, null]);
  }
  await env.DB.prepare(
    "UPDATE match_players SET knockouts = 3 WHERE match_id = 'singles' AND seat = 1",
  ).run();
  await env.DB.prepare(update!).run();
  expect(
    await env.DB.prepare(
      "SELECT knockouts FROM match_players WHERE match_id = 'singles' AND seat = 1",
    ).first("knockouts"),
  ).toBe(3);
});
