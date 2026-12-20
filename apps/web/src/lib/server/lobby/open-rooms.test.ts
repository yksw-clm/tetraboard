import { env } from "cloudflare:workers";
import { fourShogi } from "@tetraboard/four-shogi";
import { fourReversi } from "@tetraboard/four-reversi";
import { expect, test } from "vitest";
import { readOpenRooms } from "./open-rooms";

test("公開ルームは本人、空席あり、満席、対局中の順に読み、ロビーとゲームで絞る", async () => {
  const insert = env.DB.prepare(`INSERT INTO open_rooms
    (room_id, game_id, name, settings, status, seats, host_id, open_seats, listed, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  function row(
    id: string,
    updated: number,
    options: {
      otherGame?: boolean;
      mine?: boolean;
      full?: boolean;
      playing?: boolean;
      hidden?: boolean;
    } = {},
  ) {
    const game = options.otherGame ? fourReversi : fourShogi;
    const playerId = options.mine ? "me" : "another";
    return insert.bind(
      id,
      game.id,
      id,
      JSON.stringify(game.defaultSettings),
      options.playing ? "playing" : "waiting",
      JSON.stringify([{ kind: "human", playerId }, options.full ? { kind: "cpu" } : null]),
      playerId,
      options.full ? 0 : 1,
      options.hidden ? 0 : 1,
      updated,
    );
  }
  await env.DB.batch([
    row("waiting-old", 1),
    row("waiting-new", 5),
    row("waiting-middle", 3),
    row("playing", 15, { playing: true, full: true }),
    row("own-playing", 2, { mine: true, playing: true, full: true }),
    row("full", 10, { full: true }),
    row("hidden", 20, { hidden: true }),
    row("other-game", 7, { otherGame: true }),
    row("own-waiting", 0, { mine: true }),
  ]);

  const lobby = await readOpenRooms(env.DB, "me", [fourShogi.id, fourReversi.id]);
  expect(lobby.map(({ roomId }) => roomId)).toEqual([
    "own-waiting",
    "other-game",
    "waiting-new",
    "waiting-middle",
  ]);
  expect(lobby[0]).toMatchObject({
    mine: true,
    seats: [
      { kind: "human", host: true },
      { kind: "empty", host: false },
    ],
  });
  expect(JSON.stringify(lobby)).not.toContain("playerId");

  const games = await readOpenRooms(env.DB, "me", fourShogi.id);
  expect(games.map(({ roomId }) => roomId)).toEqual([
    "own-playing",
    "own-waiting",
    "waiting-new",
    "waiting-middle",
    "waiting-old",
    "full",
    "playing",
  ]);
  expect((await readOpenRooms(env.DB, null, fourReversi.id)).map(({ roomId }) => roomId)).toEqual([
    "other-game",
  ]);
});

test("ゲームごとの一覧は先頭の50件までを読む", async () => {
  await env.DB.prepare(`WITH RECURSIVE samples(n) AS (
      VALUES (1) UNION ALL SELECT n + 1 FROM samples WHERE n < 51
    )
    INSERT INTO open_rooms
      (room_id, game_id, name, settings, status, seats, host_id, open_seats, listed, updated_at)
    SELECT 'limit-' || n, ?, 'ルーム', ?, 'waiting', '[null]', 'host', 1, 1, n + 1000
    FROM samples`)
    .bind(fourShogi.id, JSON.stringify(fourShogi.defaultSettings))
    .run();
  const rooms = await readOpenRooms(env.DB, null, fourShogi.id);
  expect(rooms).toHaveLength(50);
  expect(rooms[0]?.roomId).toBe("limit-51");
  expect(rooms.at(-1)?.roomId).toBe("limit-2");
});
