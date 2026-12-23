import { ticketProtocolHeaders } from "./socket-headers.ts";
import { evictDurableObject, runInDurableObject } from "cloudflare:test";
import { runAlarmLikeProduction, startReadyMatch } from "./alarm.ts";
import { env, exports } from "cloudflare:workers";
import { replay, replayMoveCount } from "@tetraboard/game-core";
import type { GameRoomRpc, RoomResult } from "@tetraboard/realtime-api";
import { reversi, type ReversiView } from "@tetraboard/reversi";
import { assert, expect, test, vi } from "vitest";

import { archiveMatch } from "../src/room/archive.ts";
import { isShortId } from "@tetraboard/short-id";

type Room = DurableObjectStub & GameRoomRpc;

const input = { name: "ルーム", gameId: reversi.id, hostId: "host" };
const retention = 24 * 60 * 60 * 1000;
const missing = { ok: false, error: { code: "room_not_found" } };

function unwrap<T>(result: RoomResult<T>): T {
  assert(result.ok, JSON.stringify(result));
  return result.value;
}

async function start(name: string) {
  const room: Room = exports.GameRoom.getByName(name);
  unwrap(await room.create({ ...input, roomId: name }));
  unwrap(await room.join({ playerId: "host" }));
  unwrap(await room.join({ playerId: "guest" }));
  const snapshot = await startReadyMatch(room, "host");
  return { room, snapshot };
}

async function connect(room: Room, playerId: string) {
  const { ticket } = unwrap(await room.issueTicket({ playerId }));
  const { webSocket } = await room.fetch("https://example.com/", {
    headers: { Upgrade: "websocket", ...ticketProtocolHeaders(ticket) },
  });
  assert(webSocket);
  webSocket.accept();
  return webSocket;
}

function ageRoom(room: Room) {
  return runInDurableObject(room, (_, { storage }) => {
    storage.sql.exec("UPDATE room SET updated_at = ?", Date.now() - retention);
  });
}

function readAlarm(room: Room) {
  return runInDurableObject(room, (_, { storage }) => storage.getAlarm());
}

async function archived(name: string) {
  return env.DB.prepare(
    "SELECT * FROM matches JOIN match_events ON match_id = id WHERE room_id = ?",
  )
    .bind(name)
    .all<{
      id: string;
      public_id: string;
      room_id: string;
      game_id: string;
      rules_version: number;
      settings: string;
      seat_count: number;
      started_at: number;
      ended_at: number;
      outcome_detail: string;
      events: string;
      moves: number | null;
    }>();
}

async function expectRemoved(room: Room) {
  expect(await room.snapshot({ playerId: null })).toEqual(missing);
  expect(await room.issueTicket({ playerId: null })).toEqual(missing);
  expect(
    await runInDurableObject(room, async (_, { storage }) => ({
      tables: storage.sql
        .exec("SELECT name FROM sqlite_schema WHERE type = 'table' AND name <> '_cf_METADATA'")
        .toArray(),
      keys: [...storage.kv.list()],
      alarm: await storage.getAlarm(),
    })),
  ).toEqual({ tables: [], keys: [], alarm: null });
}

test("直近の結果は保存後も元の席で見え、次の対局で消える", async () => {
  const name = "archive-last-match";
  const { room, snapshot } = await start(name);
  await connect(room, "host");
  const resign = async (stub: Room, seat: number | undefined) =>
    unwrap(await stub.resign({ playerId: seat === 0 ? "host" : "guest" }));
  const finished = await resign(room, snapshot.pendingSeats[0]);
  const result = { outcome: finished.outcome, players: snapshot.seats, yourSeat: 0 };
  expect(finished.lastMatch).toEqual({ ...result, yourSeat: finished.yourSeat, publicId: null });
  await runAlarmLikeProduction(room);
  const [row] = (await archived(name)).results;
  assert(row);
  const saved = { ...result, publicId: row.public_id };
  await evictDurableObject(room);
  const restored: Room = exports.GameRoom.getByName(name);
  const read = async (playerId: string | null) => unwrap(await restored.snapshot({ playerId }));
  expect(await read("host")).toMatchObject({ status: "waiting", lastMatch: saved });
  expect((await read(null)).lastMatch).toEqual({ ...saved, yourSeat: null });
  unwrap(await restored.ready({ playerId: "host", ready: true }));
  expect(unwrap(await restored.ready({ playerId: "guest", ready: true })).lastMatch).toBeNull();
  expect(unwrap(await restored.ready({ playerId: "guest", ready: false })).lastMatch).toEqual({
    ...saved,
    yourSeat: 1,
  });
  unwrap(await restored.ready({ playerId: "host", ready: false }));
  const next = await startReadyMatch(restored, "host");
  expect(next.lastMatch).toBeNull();
  expect((await resign(restored, next.pendingSeats[0])).lastMatch?.publicId).toBeNull();
});

test.each(["resign", "moves"])("終局した対局を保存し、D1 の棋譜を再生できる (%s)", async (how) => {
  const name = "archive-" + how;
  const { room, snapshot } = await start(name);
  const socket = await connect(room, "host");
  const closed = new Promise<CloseEvent>((resolve) => socket.addEventListener("close", resolve));
  let current = snapshot;
  if (how === "resign") {
    const [seat] = current.pendingSeats;
    assert(seat !== undefined);
    const occupant = current.seats[seat];
    assert(occupant?.kind === "human");
    const { playerId } = occupant;
    current = unwrap(await room.resign({ playerId }));
  } else {
    for (let moves = 0; moves < 60 && current.status === "playing"; moves += 1) {
      const [seat] = current.pendingSeats;
      assert(seat !== undefined);
      const occupant = current.seats[seat];
      assert(occupant?.kind === "human");
      const { playerId } = occupant;
      const own = unwrap(await room.snapshot({ playerId }));
      const [square] = (own.game as ReversiView).legalMoves;
      assert(square);
      current = unwrap(await room.act({ playerId, action: { type: "place", ...square } }));
    }
  }
  expect(current.status).toBe("finished");
  const outcome = unwrap(await room.snapshot({ playerId: null })).outcome;
  assert(outcome);
  expect(await runAlarmLikeProduction(room)).toBe(true);

  const { results } = await archived(name);
  expect(results).toHaveLength(1);
  const [row] = results;
  assert(row && row.game_id === reversi.id);
  expect(row.room_id).toBe(name);
  expect(row.moves).toBeGreaterThan(0);
  expect(row.moves).toBe(replayMoveCount(reversi, JSON.parse(row.events)));
  expect(isShortId(row.public_id)).toBe(true);
  expect(row.started_at).toBeLessThanOrEqual(row.ended_at);
  expect(JSON.parse(row.outcome_detail)).toEqual(outcome.detail);
  expect(
    reversi.outcome(
      replay(reversi, {
        gameId: row.game_id,
        rulesVersion: row.rules_version,
        settings: JSON.parse(row.settings),
        seatCount: row.seat_count,
        events: JSON.parse(row.events),
      }),
    ),
  ).toEqual(outcome);

  const players = await env.DB.prepare(
    "SELECT seat, kind, account_id, rank, team, ended_at, turn_order, knockouts, tactics FROM match_players WHERE match_id = ? ORDER BY seat",
  )
    .bind(row.id)
    .all();
  const acceptedAt = await runInDurableObject(room, (_, ctx) => {
    const [server] = ctx.getWebSockets();
    assert(server);
    return (server.deserializeAttachment() as { acceptedAt: number }).acceptedAt;
  });
  expect(await readAlarm(room)).toBe(acceptedAt + 45_000);
  expect(players.results).toEqual(
    ["host", "guest"].map((account_id, seat) => ({
      seat,
      kind: "human",
      account_id,
      rank: outcome.placements.find((p) => p.seat === seat)?.rank,
      team: null,
      ended_at: row.ended_at,
      knockouts: null,
      tactics: null,
      turn_order: seat === snapshot.pendingSeats[0] ? 1 : 2,
    })),
  );
  await ageRoom(room);
  expect(await runAlarmLikeProduction(room)).toBe(true);
  expect(await closed).toMatchObject({ code: 1000, reason: "room_closed" });
  await expectRemoved(room);
  expect((await archived(name)).results).toEqual(results);
});

test("待機中のルームは期限前に残り、期限後に接続とストレージを片付ける", async () => {
  const name = "archive-waiting";
  const room: Room = exports.GameRoom.getByName(name);
  unwrap(await room.create({ ...input, roomId: name }));
  expect(await runAlarmLikeProduction(room)).toBe(true);
  expect(unwrap(await room.snapshot({ playerId: null })).status).toBe("waiting");

  const { ticket } = unwrap(await room.issueTicket({ playerId: null }));
  const response = await room.fetch("https://example.com/", {
    headers: { Upgrade: "websocket", ...ticketProtocolHeaders(ticket) },
  });
  const ws = response.webSocket;
  assert(ws);
  const closed = new Promise<CloseEvent>((resolve) => ws.addEventListener("close", resolve));
  ws.accept();
  unwrap(await room.issueTicket({ playerId: null }));
  await ageRoom(room);
  expect(await runAlarmLikeProduction(room)).toBe(true);
  expect(await closed).toMatchObject({ code: 1000, reason: "room_closed" });
  await expectRemoved(room);
  expect(unwrap(await room.create({ ...input, roomId: name })).status).toBe("waiting");
});

test("対局中のルームは 24 時間たっても片付けない", async () => {
  const { room } = await start("archive-playing");
  await runAlarmLikeProduction(room);
  const deadline = await readAlarm(room);
  await ageRoom(room);
  expect(await runAlarmLikeProduction(room)).toBe(true);
  expect(await readAlarm(room)).toBe(deadline);
  expect(unwrap(await room.snapshot({ playerId: null })).status).toBe("playing");
});

test("D1 の失敗中は終局のままで、追い出し後に再試行して待機に戻る", async () => {
  const name = "archive-retry";
  const { room, snapshot } = await start(name);
  const [seat] = snapshot.pendingSeats;
  assert(seat !== undefined);
  const occupant = snapshot.seats[seat];
  assert(occupant?.kind === "human");
  const { playerId } = occupant;
  await env.DB.exec("ALTER TABLE match_events RENAME TO unavailable_events");
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    unwrap(await room.resign({ playerId }));
    await ageRoom(room);
    const now = Date.now();
    expect(await runAlarmLikeProduction(room)).toBe(true);
    expect(unwrap(await room.snapshot({ playerId: null })).status).toBe("finished");
    const pending = await runInDurableObject(room, (_, { storage }) =>
      storage.sql
        .exec<{ id: string; archive_retry_at: number }>(
          "SELECT id, archive_retry_at, archive_attempts, archived_at FROM match",
        )
        .one(),
    );
    expect(pending).toMatchObject({ archive_attempts: 1, archived_at: null });
    expect(log.mock.calls).toEqual([
      [
        {
          event: "match_archive_failed",
          matchId: pending.id,
          roomId: name,
          attempts: 1,
          error: expect.objectContaining({ name: "Error", message: expect.any(String) }),
        },
      ],
    ]);
    expect(pending.archive_retry_at).toBeGreaterThanOrEqual(now + 10_000);
    expect(pending.archive_retry_at).toBeLessThanOrEqual(Date.now() + 10_000);
    expect(await readAlarm(room)).toBe(pending.archive_retry_at);
    expect(
      await env.DB.prepare("SELECT id FROM matches WHERE room_id = ?").bind(name).first(),
    ).toBeNull();

    await runInDurableObject(room, (_, { storage }) => storage.deleteAlarm());
    await evictDurableObject(room);
    expect(unwrap(await room.snapshot({ playerId: null })).status).toBe("finished");
    expect(await readAlarm(room)).toBe(pending.archive_retry_at);
  } finally {
    log.mockRestore();
    await env.DB.exec("ALTER TABLE unavailable_events RENAME TO match_events");
  }

  const socket = await connect(room, "host");
  const closed = new Promise<CloseEvent>((resolve) => socket.addEventListener("close", resolve));
  await runInDurableObject(room, (_, { storage }) => {
    storage.sql.exec("UPDATE room SET updated_at = ?", Date.now());
    storage.sql.exec("UPDATE match SET archive_retry_at = ?", Date.now());
  });
  expect(await runAlarmLikeProduction(room)).toBe(true);
  expect(unwrap(await room.snapshot({ playerId: "host" })).status).toBe("waiting");
  const before = await archived(name);
  expect(before.results).toHaveLength(1);
  await ageRoom(room);
  expect(await runAlarmLikeProduction(room)).toBe(true);
  expect(await closed).toMatchObject({ code: 1000, reason: "room_closed" });
  await expectRemoved(room);
  expect(unwrap(await room.create({ ...input, roomId: name })).status).toBe("waiting");
  expect((await archived(name)).results).toEqual(before.results);
  const players = await env.DB.prepare(
    "SELECT COUNT(*) AS count FROM match_players JOIN matches ON match_id = id WHERE room_id = ?",
  )
    .bind(name)
    .first("count");
  expect(players).toBe(2);
});

test("版 1 で終局した対局を起動時に保存待ちへ移す", async () => {
  const name = "archive-schema-v1";
  const { room, snapshot } = await start(name);
  const [seat] = snapshot.pendingSeats;
  assert(seat !== undefined);
  const occupant = snapshot.seats[seat];
  assert(occupant?.kind === "human");
  const { playerId } = occupant;
  const finished = unwrap(await room.resign({ playerId }));
  const createdAt = await runInDurableObject(room, async (_, { storage }) => {
    await storage.deleteAlarm();
    storage.sql.exec(
      `DROP TABLE match;
      DROP TABLE chat_messages;
      DROP TABLE rated_seats;
      DROP TABLE rated;
      DROP TABLE tournament;
      ALTER TABLE room DROP COLUMN starts_at;
      ALTER TABLE room DROP COLUMN updated_at;
      ALTER TABLE room DROP COLUMN room_id;
      ALTER TABLE room DROP COLUMN cpu_move_delay_ms;
      ALTER TABLE room DROP COLUMN name;
      ALTER TABLE room DROP COLUMN index_listed;
      ALTER TABLE room DROP COLUMN index_retry_at;
      ALTER TABLE room DROP COLUMN index_attempts;
      ALTER TABLE room DROP COLUMN vacated_at;
      ALTER TABLE room DROP COLUMN host_left;
      ALTER TABLE seats RENAME TO new_seats;
      CREATE TABLE seats (seat INTEGER PRIMARY KEY, player_id TEXT NOT NULL UNIQUE, joined_at INTEGER NOT NULL);
      INSERT INTO seats SELECT seat, player_id, joined_at FROM new_seats;
      DROP TABLE new_seats;
      ALTER TABLE match_players RENAME TO new_match_players;
      CREATE TABLE match_players (seat INTEGER PRIMARY KEY, player_id TEXT NOT NULL);
      INSERT INTO match_players SELECT seat, player_id FROM new_match_players;
      DROP TABLE new_match_players;`,
    );
    storage.kv.put("schema-version", 1);
    return storage.sql.exec<{ created_at: number }>("SELECT created_at FROM room").one().created_at;
  });

  await evictDurableObject(room);
  expect(unwrap(await room.snapshot({ playerId }))).toMatchObject({
    name: "ルーム",
    outcome: finished.outcome,
  });
  const { id } = await runInDurableObject(room, (_, { storage }) =>
    storage.sql.exec<{ id: string }>("SELECT id FROM match").one(),
  );
  expect(await runAlarmLikeProduction(room)).toBe(true);
  await expectRemoved(room);
  const row = await env.DB.prepare("SELECT room_id, started_at FROM matches WHERE id = ?")
    .bind(id)
    .first();
  expect(row).toEqual({ room_id: null, started_at: createdAt });
});

test("公開 ID が重なった書き込みを取り消し、別の ID で再試行する", async () => {
  const match = {
    id: "public-id-first",
    roomId: null,
    gameId: "reversi",
    tournamentId: "cup",
    rulesVersion: 1,
    seatCount: 2,
    startedAt: 1,
    endedAt: 2,
    settingsJson: "{}",
    eventsJson: "[]",
    moves: null,
    turnOrder: null,
    knockouts: null,
    tactics: null,
    players: [
      { kind: "human", playerId: "public-id-player" },
      { kind: "cpu", level: 1 },
    ],
    outcome: {
      placements: [
        { seat: 0, rank: 1 },
        { seat: 1, rank: 2 },
      ],
      detail: {},
    },
  } as const;
  const firstId = "1111111111";
  const secondId = "2222222222";
  const other = { ...match, id: "public-id-second" };
  await env.DB.prepare("INSERT INTO accounts VALUES (?, 0)").bind("public-id-player").run();
  await archiveMatch(env.DB, match, () => firstId);
  expect(await archiveMatch(env.DB, match, () => secondId)).toBe(firstId);
  const readTally = () =>
    env.DB.prepare(`
    SELECT period, matches, wins FROM match_tallies
    WHERE account_id = ? AND game_id = ? ORDER BY period
  `)
      .bind(match.players[0].playerId, match.gameId)
      .all();
  expect((await readTally()).results).toEqual([
    { period: "1970-01", matches: 1, wins: 1 },
    { period: "all", matches: 1, wins: 1 },
  ]);
  await expect(archiveMatch(env.DB, other, () => firstId)).rejects.toThrow(/matches\.public_id/);
  const readIds = () =>
    env.DB.prepare("SELECT id, public_id FROM matches WHERE id IN (?, ?) ORDER BY id")
      .bind(match.id, other.id)
      .all();
  expect((await readIds()).results).toEqual([{ id: match.id, public_id: firstId }]);
  await archiveMatch(env.DB, other, () => secondId);
  expect((await readIds()).results).toEqual([
    { id: match.id, public_id: firstId },
    { id: other.id, public_id: secondId },
  ]);
  expect((await readTally()).results).toEqual([
    { period: "1970-01", matches: 2, wins: 2 },
    { period: "all", matches: 2, wins: 2 },
  ]);
});

test("同じルームの 2 局を別々に保存し、待機に戻っても CPU とチャットが残る", async () => {
  const roomId = "archive-rematch";
  const room: Room = exports.GameRoom.getByName(roomId);
  unwrap(await room.create({ ...input, roomId, cpuMoveDelayMs: 0 }));
  unwrap(await room.join({ playerId: "host" }));
  unwrap(await room.addCpu({ playerId: "host", level: 1 }));
  expect(await room.removePlayer({ playerId: "host", seat: 1 })).toMatchObject({
    ok: false,
    error: { code: "not_player_seat" },
  });
  const socket = await connect(room, "host");
  const posted = new Promise<void>((resolve) => {
    socket.addEventListener("message", ({ data }) => {
      const message = JSON.parse(data as string);
      if (message.type === "result" && message.requestId === "chat") resolve();
    });
  });
  socket.send(JSON.stringify({ type: "chat", text: "よろしくお願いします", requestId: "chat" }));
  await posted;
  const ids = new Set<string>();
  for (let round = 0; round < 2; round++) {
    await startReadyMatch(room, "host");
    const id = await runInDurableObject(
      room,
      (_, { storage }) => storage.sql.exec<{ id: string }>("SELECT id FROM match").one().id,
    );
    ids.add(id);
    // CPU が先手なら、先に 1 手指す。
    const current = unwrap(await room.snapshot({ playerId: "host" }));
    if (!current.pendingSeats.includes(0)) {
      await runAlarmLikeProduction(room);
    }
    expect(unwrap(await room.resign({ playerId: "host" })).status).toBe("finished");
    await runAlarmLikeProduction(room);
    expect(unwrap(await room.snapshot({ playerId: "host" }))).toMatchObject({
      status: "waiting",
      seats: [
        { kind: "human", playerId: "host" },
        { kind: "cpu", level: 1 },
      ],
      readySeats: [1],
      startsAt: null,
    });
    const tables = await runInDurableObject(room, (_, { storage: { sql } }) =>
      sql
        .exec(
          "SELECT (SELECT count(*) FROM match) AS matches, (SELECT body FROM chat_messages) AS chat",
        )
        .one(),
    );
    expect(tables).toEqual({ matches: 0, chat: "よろしくお願いします" });
  }
  expect(ids.size).toBe(2);
  expect(new Set((await archived(roomId)).results.map(({ id }) => id))).toEqual(ids);
  socket.close(1000);
});

test.each([false, true])(
  "D1 への保存直後に追い出されても待機に戻る（保存済みの印 %s）",
  async (marked) => {
    const name = `archive-restart-${marked}`;
    const { room, snapshot } = await start(name);
    const socket = await connect(room, "host");
    const turn = snapshot.seats[snapshot.pendingSeats[0]!];
    assert(turn?.kind === "human");
    const finished = unwrap(await room.resign({ playerId: turn.playerId }));
    const record = unwrap(await room.record());
    assert(finished.outcome);
    const match = await runInDurableObject(room, (_, { storage }) =>
      storage.sql
        .exec<{ id: string; started_at: number; ended_at: number }>(
          "SELECT id, started_at, ended_at FROM match",
        )
        .one(),
    );
    await archiveMatch(env.DB, {
      id: match.id,
      roomId: name,
      gameId: record.gameId,
      rulesVersion: record.rulesVersion,
      settingsJson: JSON.stringify(record.settings),
      seatCount: record.seatCount,
      startedAt: match.started_at,
      endedAt: match.ended_at,
      eventsJson: JSON.stringify(record.events),
      moves: replayMoveCount(reversi, record.events as { type: string }[]),
      players: record.players,
      turnOrder: null,
      knockouts: null,
      tactics: null,
      outcome: finished.outcome,
    });
    if (marked) {
      await runInDurableObject(room, async (_, { storage }) => {
        storage.sql.exec("UPDATE match SET archived_at = ?", Date.now());
        await storage.deleteAlarm();
      });
    }
    await evictDurableObject(room);
    expect(unwrap(await room.snapshot({ playerId: "host" })).status).toBe("finished");
    await runAlarmLikeProduction(room);
    expect(unwrap(await room.snapshot({ playerId: "host" })).status).toBe("waiting");
    expect((await archived(name)).results).toHaveLength(1);
    socket.close(1000);
  },
);

test("四人将棋の終局保存で CPU を含む全席に撃破数と戦法を書く", async () => {
  const id = "archive-knockouts";
  await archiveMatch(env.DB, {
    id,
    roomId: null,
    gameId: "four-shogi",
    rulesVersion: 1,
    seatCount: 4,
    startedAt: 1,
    endedAt: 2,
    settingsJson: "{}",
    eventsJson: "[]",
    moves: null,
    turnOrder: [1, 2, 3, 4],
    knockouts: [0, 2, 1, 0],
    tactics: [0, 3, 0, 32768],
    players: [
      { kind: "human", playerId: "host" },
      { kind: "cpu", level: 1 },
      { kind: "cpu", level: 1 },
      { kind: "cpu", level: 1 },
    ],
    outcome: {
      placements: [
        { seat: 0, rank: 4 },
        { seat: 1, rank: 1 },
        { seat: 2, rank: 2 },
        { seat: 3, rank: 3 },
      ],
      detail: {},
    },
  });
  const { results } = await env.DB.prepare(
    "SELECT knockouts, tactics FROM match_players WHERE match_id = ? ORDER BY seat",
  )
    .bind(id)
    .all();
  expect(results).toEqual([
    { knockouts: 0, tactics: 0 },
    { knockouts: 2, tactics: 3 },
    { knockouts: 1, tactics: 0 },
    { knockouts: 0, tactics: 32768 },
  ]);
});
