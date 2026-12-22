import { env } from "cloudflare:workers";
import { fourGomoku } from "@tetraboard/four-gomoku";
import { fourReversi } from "@tetraboard/four-reversi";
import { fourShogi } from "@tetraboard/four-shogi";
import type { GameDefinition, GameTypes } from "@tetraboard/game-core";
import { gomoku } from "@tetraboard/gomoku";
import { reversi } from "@tetraboard/reversi";
import { shogi } from "@tetraboard/shogi";
import { expect, inject, test } from "vitest";

function sample<T extends GameTypes>(game: GameDefinition<T>) {
  const seats = game.seats.min;
  const initial = game.initialState(game.defaultSettings, seats);
  const events = game.setup(initial, { now: 10, random: () => 0.7 });
  const state = events.reduce(game.apply, initial);
  // 先頭より後ろは読まなくても埋められる。
  return {
    gameId: game.id,
    seats,
    events: `[${JSON.stringify(events[0])},{"type":"played"}]`,
    order: game.turnOrder?.(state),
  };
}

async function orders(id: string) {
  const { results } = await env.DB.prepare(
    "SELECT turn_order FROM match_players WHERE match_id = ? ORDER BY seat",
  )
    .bind(id)
    .all<{ turn_order: number | null }>();
  return results.map(({ turn_order }) => turn_order);
}

test("棋譜の最初の出来事から 6 ゲームの手番を埋め、壊れた行を飛ばす", async () => {
  const samples = [
    sample(shogi),
    sample(fourShogi),
    sample(reversi),
    sample(fourReversi),
    sample(gomoku),
    sample(fourGomoku),
    ...[
      "[",
      '[{"type":"played","black":0}]',
      '[{"type":"started","black":0',
      '[{"type":"started","black":"0"}]',
      '[{"type":"started","black":null}]',
      '[{"type":"started",bad}]',
    ].map((events) => ({ gameId: "reversi", seats: 2, events, order: [null, null] })),
    ...['["south","south"]', '["south",null]', '"[\\"south\\",\\"north\\"]"'].map((sides) => ({
      gameId: "shogi",
      seats: 2,
      events: `[{"type":"started","sides":${sides}}]`,
      order: [null, null],
    })),
    { gameId: "unknown", seats: 2, events: '[{"type":"started","black":0}]', order: [null, null] },
  ];
  const ids = samples.map((_, index) => `backfill-${index}`);
  await env.DB.batch(
    samples.flatMap(({ gameId, seats, events }, index) => {
      const id = ids[index]!;
      return [
        env.DB.prepare(`INSERT INTO matches (id, public_id, game_id, rules_version, settings, seat_count, started_at, ended_at, outcome_detail)
        VALUES (?, ?, ?, 1, '{}', ?, 10, 20, '{}')`).bind(id, `public-${id}`, gameId, seats),
        env.DB.prepare("INSERT INTO match_events (match_id, events) VALUES (?, ?)").bind(
          id,
          events,
        ),
        ...Array.from({ length: seats }, (_, seat) =>
          env.DB.prepare(`INSERT INTO match_players
        (match_id, seat, kind, account_id, rank, ended_at) VALUES (?, ?, 'human', 'test', 1, 20)`).bind(
            id,
            seat,
          ),
        ),
      ];
    }),
  );
  const migrate = inject("migrations").find(
    ({ name }) => name === "0028_match_players_turn_order.sql",
  );
  const update = migrate?.queries.find((query) => query.startsWith("WITH first_events"));
  expect(update).toBeDefined();
  await env.DB.prepare(update!).run();
  for (const [index, entry] of samples.entries())
    expect(await orders(ids[index]!)).toEqual(entry.order);
  await env.DB.prepare("UPDATE match_players SET turn_order = 4 WHERE match_id = ? AND seat = 0")
    .bind(ids[0])
    .run();
  await env.DB.prepare(update!).run();
  expect((await orders(ids[0]!))[0]).toBe(4);
});
