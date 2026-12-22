import { env } from "cloudflare:workers";
import { fourGomoku } from "@tetraboard/four-gomoku";
import { fourShogi } from "@tetraboard/four-shogi";
import { fourReversi } from "@tetraboard/four-reversi";
import { shogi } from "@tetraboard/shogi";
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
    row("own-hidden", -1, { mine: true, full: true, hidden: true }),
    row("other-game-own-hidden", -2, { mine: true, otherGame: true, hidden: true }),
    ...["own-playing", "own-waiting", "own-hidden", "other-game-own-hidden"].map((id) =>
      env.DB.prepare("INSERT INTO open_room_seats (room_id, account_id) VALUES (?, ?)").bind(
        id,
        "me",
      ),
    ),
  ]);

  const lobby = await readOpenRooms(env.DB, "me", [fourShogi.id, fourReversi.id]);
  expect(lobby.map(({ roomId }) => roomId)).toEqual([
    "own-playing",
    "own-waiting",
    "own-hidden",
    "other-game-own-hidden",
  ]);
  expect(
    (await readOpenRooms(env.DB, null, [fourShogi.id, fourReversi.id])).map(({ roomId }) => roomId),
  ).toEqual(["other-game", "waiting-new", "waiting-middle", "waiting-old"]);
  expect(lobby[1]).toMatchObject({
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
    "own-hidden",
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

test("ロビーは本人、募集中、退室していない人間がいる対局の順に出す", async () => {
  const insert = env.DB.prepare(`INSERT INTO open_rooms
    (room_id, game_id, name, settings, status, seats, host_id, open_seats, listed, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, 'host', ?, 1, ?)`);
  const left = { kind: "human", playerId: "host", left: true };
  const human = { kind: "human", playerId: "another" };
  const cpu = { kind: "cpu" };
  await env.DB.batch([
    ...[
      ["own", "waiting", [human, null], 1, 0],
      ["waiting", "waiting", [human, null], 1, 1],
      ["waiting-full", "waiting", [human, cpu], 0, 2],
      ["playing-with-human", "playing", [left, human], 0, 3],
      ["all-left", "playing", [left, cpu], 0, 4],
      ["cpu-only", "playing", [cpu, cpu], 0, 5],
    ].map(([id, status, seats, openSeats, updated]) =>
      insert.bind(
        id,
        fourGomoku.id,
        id,
        JSON.stringify(fourGomoku.defaultSettings),
        status,
        JSON.stringify(seats),
        openSeats,
        updated,
      ),
    ),
    env.DB.prepare("INSERT INTO open_room_seats (room_id, account_id) VALUES ('own', 'another')"),
  ]);

  const lobby = await readOpenRooms(env.DB, "another", [fourGomoku.id]);
  expect(lobby.map(({ roomId }) => roomId)).toEqual(["own", "waiting", "playing-with-human"]);
  const game = await readOpenRooms(env.DB, "another", fourGomoku.id);
  expect(game.map(({ roomId }) => roomId)).toEqual([
    "own",
    "waiting",
    "waiting-full",
    "playing-with-human",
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
  await env.DB.batch([
    env.DB.prepare(
      "UPDATE open_rooms SET listed = 0, seats = ?, open_seats = 0 WHERE room_id = ?",
    ).bind(JSON.stringify([{ kind: "human", playerId: "host" }]), "limit-1"),
    env.DB.prepare("INSERT INTO open_room_seats (room_id, account_id) VALUES (?, ?)").bind(
      "limit-1",
      "host",
    ),
  ]);
  const rooms = await readOpenRooms(env.DB, "host", fourShogi.id);
  expect(rooms).toHaveLength(50);
  expect(rooms[0]).toMatchObject({ roomId: "limit-1", mine: true });
  expect(rooms[1]?.roomId).toBe("limit-51");
  expect(rooms.at(-1)?.roomId).toBe("limit-3");
});

test.each([
  ["reversi", {}],
  ["gomoku", { forbiddenRules: true }],
])("%s の公開ルームはモードなしで時計の設定を読む", async (gameId, fixed) => {
  const timeControl = { mainMs: 60_000, byoyomiMs: 30_000 };
  await env.DB.prepare(`INSERT INTO open_rooms
      (room_id, game_id, name, settings, status, seats, host_id, open_seats, listed, updated_at)
      VALUES (?, ?, '対局', ?, 'waiting', '[null,null]', 'host', 2, 1, 1)`)
    .bind(`${gameId}-test`, gameId, JSON.stringify({ ...fixed, timeControl }))
    .run();
  const rooms = await readOpenRooms(env.DB, null, gameId);
  expect(rooms).toHaveLength(1);
  expect(rooms[0]).toMatchObject({ gameId, timeControl });
  expect(rooms[0]).not.toHaveProperty("mode");
});

test("ホストのいないレート戦も一覧に載り、ホストの印は付かない", async () => {
  await env.DB.prepare(`INSERT INTO open_rooms
    (room_id, game_id, name, settings, status, seats, host_id, open_seats, listed, updated_at, rated)
    VALUES ('rated-room', ?, 'レート戦', ?, 'playing', ?, '', 0, 1, 1, 1)`)
    .bind(
      shogi.id,
      JSON.stringify(shogi.defaultSettings),
      JSON.stringify([
        { kind: "human", playerId: "member" },
        { kind: "human", playerId: "opponent" },
      ]),
    )
    .run();
  const rooms = await readOpenRooms(env.DB, null, [shogi.id]);
  expect(rooms).toMatchObject([
    {
      roomId: "rated-room",
      status: "playing",
      seats: [
        { kind: "human", host: false },
        { kind: "human", host: false },
      ],
    },
  ]);
});
