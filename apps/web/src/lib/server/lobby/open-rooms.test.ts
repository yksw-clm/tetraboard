import { env } from "cloudflare:workers";
import { fourGomoku } from "@tetraboard/four-gomoku";
import { fourShogi } from "@tetraboard/four-shogi";
import { fourReversi } from "@tetraboard/four-reversi";
import { shogi } from "@tetraboard/shogi";
import { expect, test } from "vitest";
import { autoAvatar, avatarPresets } from "#lib/profile/avatars.ts";
import {
  openRoomPlayersStatement,
  openRoomsStatement,
  readOpenRoomRows,
  readOpenRooms,
} from "./open-rooms";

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
      threePlayerAttackProhibited?: false;
    } = {},
  ) {
    const game = options.otherGame ? fourReversi : fourShogi;
    const playerId = options.mine ? "me" : "another";
    return insert.bind(
      id,
      game.id,
      id,
      JSON.stringify({
        ...game.defaultSettings,
        ...(!options.otherGame && options.threePlayerAttackProhibited === false
          ? { threePlayerAttackProhibited: false }
          : {}),
      }),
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
    row("waiting-new", 5, { threePlayerAttackProhibited: false }),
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
  expect(games.find(({ roomId }) => roomId === "waiting-new")?.threePlayerAttackProhibited).toBe(
    false,
  );
  expect(lobby.find(({ gameId }) => gameId === fourReversi.id)).not.toHaveProperty(
    "threePlayerAttackProhibited",
  );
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

test.each([0, 1])("ゲームごとの一覧は先頭の50件までを読む（本人の公開設定 %i）", async (listed) => {
  const game = listed ? fourReversi : fourShogi;
  const prefix = listed ? "listed-limit-" : "limit-";
  const ownRoom = prefix + "1";
  await env.DB.prepare(`WITH RECURSIVE samples(n) AS (
      VALUES (1) UNION ALL SELECT n + 1 FROM samples WHERE n < 51
    )
    INSERT INTO open_rooms
      (room_id, game_id, name, settings, status, seats, host_id, open_seats, listed, updated_at)
    SELECT ? || n, ?, 'ルーム', ?, 'waiting', '[null]', 'host', 1, 1, n + 1000
    FROM samples`)
    .bind(prefix, game.id, JSON.stringify(game.defaultSettings))
    .run();
  await env.DB.batch([
    env.DB.prepare(
      "UPDATE open_rooms SET listed = ?, seats = ?, open_seats = ?, updated_at = ? WHERE room_id = ?",
    ).bind(
      listed,
      JSON.stringify([{ kind: "human", playerId: "host" }]),
      listed,
      listed ? 2000 : 1001,
      ownRoom,
    ),
    env.DB.prepare("INSERT INTO open_room_seats (room_id, account_id) VALUES (?, ?)").bind(
      ownRoom,
      "host",
    ),
  ]);
  const rooms = await readOpenRooms(env.DB, "host", game.id);
  expect(rooms).toHaveLength(50);
  expect(rooms[0]).toMatchObject({ roomId: ownRoom, mine: true });
  expect(rooms.filter(({ roomId }) => roomId === ownRoom)).toHaveLength(1);
  expect(rooms[1]?.roomId).toBe(prefix + "51");
  expect(rooms.at(-1)?.roomId).toBe(prefix + "3");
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
      rated: true,
      seats: [
        { kind: "human", host: false },
        { kind: "human", host: false },
      ],
    },
  ]);
});

test("公開ルームのレート戦の印はレート戦だけに付ける", () => {
  const row = {
    game_id: shogi.id,
    name: "対局",
    settings: JSON.stringify(shogi.defaultSettings),
    status: "playing",
    seats: "[null,null]",
    host_id: "",
    open_seats: 0,
    mine: 0,
  };
  const [ordinary, rated] = readOpenRoomRows(
    [
      { ...row, room_id: "ordinary-room", rated: 0 },
      { ...row, room_id: "rated-room", rated: 1 },
    ],
    [],
  );
  expect(ordinary).not.toHaveProperty("rated");
  expect(rated).toHaveProperty("rated", true);
});

test("ロビーは募集中を優先し、残りを対局中で埋める。同じ更新時刻ではルーム ID 順", async () => {
  const db = env.DB;
  const insert = db.prepare(`INSERT INTO open_rooms
    (room_id, game_id, name, settings, status, seats, host_id, open_seats, listed, updated_at)
    VALUES (?, ?, 'ルーム', ?, ?, '[{"kind":"human","playerId":"host"},null]', 'host', ?, 1, ?)`);
  function room(id: string, status: "waiting" | "playing", updated: number) {
    return insert.bind(
      id,
      shogi.id,
      JSON.stringify(shogi.defaultSettings),
      status,
      status === "waiting" ? 1 : 0,
      updated,
    );
  }
  const lobbyIds = async () =>
    (await readOpenRooms(db, null, [shogi.id])).map(({ roomId }) => roomId);

  await db.batch([
    room("waiting-b", "waiting", 1),
    room("waiting-a", "waiting", 1),
    room("playing-c", "playing", 9),
    room("playing-b", "playing", 10),
    room("playing-a", "playing", 10),
  ]);
  expect(await lobbyIds()).toEqual(["waiting-a", "waiting-b", "playing-a", "playing-b"]);

  await db.batch([room("waiting-d", "waiting", 1), room("waiting-c", "waiting", 1)]);
  expect(await lobbyIds()).toEqual(["waiting-a", "waiting-b", "waiting-c", "waiting-d"]);
});

test("退室した人も、一覧に載る対局の席にはプロフィールのアバターが入る", async () => {
  const host = "left-host";
  const player = "active-player";
  const hostAvatar = avatarPresets.find(({ id }) => id !== autoAvatar(host))!.id;
  const playerAvatar = avatarPresets.find(
    ({ id }) => id !== autoAvatar(player) && id !== hostAvatar,
  )!.id;
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts VALUES (?, 0), (?, 0)").bind(host, player),
    env.DB.prepare(`INSERT INTO profiles (account_id, avatar_preset, updated_at)
      VALUES (?, ?, 0), (?, ?, 0)`).bind(host, hostAvatar, player, playerAvatar),
    env.DB.prepare(`INSERT INTO open_rooms
      (room_id, game_id, name, settings, status, seats, host_id, open_seats, listed, updated_at)
      VALUES ('with-avatars', ?, '対局', ?, 'playing', ?, ?, 0, 1, 1)`).bind(
      shogi.id,
      JSON.stringify(shogi.defaultSettings),
      JSON.stringify([
        { kind: "human", playerId: host, left: true },
        { kind: "human", playerId: player },
      ]),
      host,
    ),
  ]);

  const rooms = await readOpenRooms(env.DB, host, shogi.id);
  const room = rooms.find(({ roomId }) => roomId === "with-avatars");
  expect(room).toMatchObject({ roomId: "with-avatars", mine: false });
  expect(room?.seats).toEqual([
    { kind: "human", host: true, avatar: { kind: "preset", id: hostAvatar } },
    { kind: "human", host: false, avatar: { kind: "preset", id: playerAvatar } },
  ]);
});

test("各区分に古いルームが増えても一覧が読む行数は増えない", async () => {
  const db = env.DB;
  const insert = db.prepare(`WITH RECURSIVE samples(n) AS (
      VALUES (1) UNION ALL SELECT n + 1 FROM samples WHERE n < ?1
    ), categories(rank, status, seats, open_seats, listed) AS (
      VALUES
        (1, 'waiting', '[{"kind":"human","playerId":"host"},null]', 1, 1),
        (2, 'waiting', '[{"kind":"human","playerId":"host"},{"kind":"cpu"}]', 0, 1),
        (3, 'playing', '[{"kind":"human","playerId":"host"},{"kind":"cpu"}]', 0, 1),
        (4, 'playing', '[{"kind":"cpu"},{"kind":"cpu"}]', 0, 1),
        (5, 'waiting', '[{"kind":"human","playerId":"host"},null]', 1, 0)
    )
    INSERT INTO open_rooms
      (room_id, game_id, name, settings, status, seats, host_id, open_seats, listed, updated_at)
    SELECT (?2 + n) || '-' || rank, ?3, 'ルーム', ?4, status, seats, 'host', open_seats, listed,
      (?2 + n) * 5 + rank
    FROM samples CROSS JOIN categories`);
  const settings = JSON.stringify(shogi.defaultSettings);
  // ロビーは全ゲームを読む。ゲームが 1 つだと、ゲームの索引でも新しい順に読めてしまう。
  const lobbyGames = [shogi.id, fourShogi.id, fourReversi.id, fourGomoku.id];
  // ルームの文と、同じルームの席のプロフィールを読む文の両方を測る。
  const readLists = () =>
    Promise.all(
      [lobbyGames, shogi.id].flatMap((game) => [
        openRoomsStatement(db, null, game).all(),
        openRoomPlayersStatement(db, null, game).all(),
      ]),
    );

  await insert.bind(60, 600, shogi.id, settings).run();
  const before = await readLists();
  expect(before.map(({ results }) => results.length)).toEqual([4, 1, 50, 1]);

  await insert.bind(600, 0, shogi.id, settings).run();
  const after = await readLists();
  after.forEach((read, index) => {
    expect(read.results).toEqual(before[index]!.results);
    expect(read.meta.rows_read).toBeLessThanOrEqual(before[index]!.meta.rows_read);
  });
});
