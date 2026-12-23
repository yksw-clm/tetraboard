import { ticketProtocolHeaders } from "./socket-headers.ts";
import { evictDurableObject, runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { fourReversi, type FourReversiView } from "@tetraboard/four-reversi";
import { clockDeadline } from "@tetraboard/game-core";
import type { GameRoomRpc, RoomResult, RoomSnapshot } from "@tetraboard/realtime-api";
import { reversi, type ReversiView } from "@tetraboard/reversi";
import { afterEach, assert, expect, onTestFinished, test, vi } from "vitest";
import { setRoomRandomForTest } from "../src/room/random.ts";
import { readAlarm, runAlarmLikeProduction } from "./alarm.ts";
import { countStorageWrites } from "./storage-writes.ts";

type Room = DurableObjectStub & GameRoomRpc;

const hostId = "host";
const guestId = "guest";
const mainMs = 600_000;

const shortestGame = [
  [3, 2],
  [2, 2],
  [1, 2],
  [3, 1],
  [4, 0],
  [3, 5],
  [3, 6],
  [4, 2],
  [5, 3],
] as const;

afterEach(() => {
  vi.useRealTimers();
  setRoomRandomForTest();
});

function unwrap<T>(result: RoomResult<T>): T {
  assert(result.ok, JSON.stringify(result));
  return result.value;
}

async function createRoom(roomId: string, clockMs = mainMs, cpu = false) {
  // workerd の実時間では発火させず、テストで時刻を進めて起こす。
  const now = Date.now() + 60_000;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
  const room: Room = exports.GameRoom.getByName(roomId);
  unwrap(
    await room.create({
      roomId,
      name: "ルーム",
      gameId: cpu ? fourReversi.id : reversi.id,
      hostId,
      settings: {
        ...(cpu ? { mode: "singles" } : {}),
        timeControl: { mainMs: clockMs, byoyomiMs: 0 },
      },
    }),
  );
  unwrap(await room.join({ playerId: hostId }));
  if (cpu) {
    for (let i = 0; i < 3; i++) unwrap(await room.addCpu({ playerId: hostId, level: 1 }));
  } else {
    unwrap(await room.join({ playerId: guestId }));
  }
  const { ticket } = unwrap(await room.issueTicket({ playerId: hostId }));
  const { webSocket } = await room.fetch("https://example.com/", {
    headers: { Upgrade: "websocket", ...ticketProtocolHeaders(ticket) },
  });
  assert(webSocket);
  webSocket.accept();
  onTestFinished(() => webSocket.close(1000));
  expect(await runAlarmLikeProduction(room)).toBe(true);
  return room;
}

async function prepareStart(room: Room, players = [hostId, guestId]) {
  for (const playerId of players) unwrap(await room.ready({ playerId, ready: true }));
  const { startsAt } = unwrap(await room.snapshot({ playerId: null }));
  assert(startsAt !== null);
  vi.setSystemTime(startsAt);
}

async function move(room: Room, snapshot: RoomSnapshot, [x, y]: readonly [number, number]) {
  const [seat] = snapshot.pendingSeats;
  assert(seat !== undefined);
  const occupant = snapshot.seats[seat];
  assert(occupant?.kind === "human");
  return unwrap(await room.act({ playerId: occupant.playerId, action: { type: "place", x, y } }));
}

function readEventsTable(room: Room) {
  return runInDurableObject(room, (_, { storage: { sql } }) =>
    sql.exec("SELECT type, name, sql FROM sqlite_master WHERE tbl_name = 'events'").toArray(),
  );
}

test("対局中の手は出来事の 1 行だけを書き、終局・開始・待機の行数も抑える", async () => {
  const room = await createRoom("room-writes");
  const migratedTable = await readEventsTable(room);
  expect(migratedTable).toEqual([{ type: "table", name: "events", sql: expect.any(String) }]);

  await prepareStart(room);
  const start = await countStorageWrites(room, () => runAlarmLikeProduction(room));
  expect(start.total).toBeLessThanOrEqual(15);
  expect(start.kvRows).toBe(1);
  let snapshot = unwrap(await room.snapshot({ playerId: null }));
  expect(snapshot.status).toBe("playing");

  for (const square of shortestGame.slice(0, -1)) {
    const writes = await countStorageWrites(room, async () => {
      snapshot = await move(room, snapshot, square);
    });
    expect(writes).toEqual({
      sqlRows: 1,
      kvRows: 0,
      alarmSets: 0,
      alarmDeletes: 0,
      total: 1,
      byStatement: { "INSERT INTO events (seq, event) VALUES (?, ?)": 1 },
    });
  }
  const finalSquare = shortestGame.at(-1);
  assert(finalSquare !== undefined);
  const finish = await countStorageWrites(room, async () => {
    snapshot = await move(room, snapshot, finalSquare);
  });
  expect(finish.total).toBeLessThanOrEqual(7);
  expect(finish.alarmSets).toBe(1);
  expect(snapshot.status).toBe("finished");
  const waiting = await countStorageWrites(room, () => runAlarmLikeProduction(room));
  // 保存のあと、直近の対局（棋譜の ID）を 1 行だけ書く（ADR 0198 決定 3）。
  expect(waiting.total).toBeLessThanOrEqual(14);
  expect(waiting.kvRows).toBe(1);
  expect(waiting.byStatement["CREATE TABLE events ( seq INTEGER PRIMARY KEY, event TEXT NO"]).toBe(
    2,
  );
  expect(waiting.byStatement["DELETE FROM events"]).toBeUndefined();
  expect(
    waiting.byStatement["UPDATE seats SET ready_at = NULL WHERE ready_at IS NOT NULL"],
  ).toBeUndefined();
  expect(unwrap(await room.snapshot({ playerId: null })).status).toBe("waiting");
  expect(await readEventsTable(room)).toEqual(migratedTable);
  await runInDurableObject(room, (_, { storage: { sql } }) => {
    expect(sql.exec("SELECT * FROM events").toArray()).toEqual([]);
  });
  await prepareStart(room);
  const restart = await countStorageWrites(room, () => runAlarmLikeProduction(room));
  // 次の対局が始まったら、直近の対局の行を消す。
  expect(restart.total).toBeLessThanOrEqual(15);
  expect(restart.kvRows).toBe(1);
  snapshot = unwrap(await room.snapshot({ playerId: null }));
  expect(snapshot.status).toBe("playing");
  await move(room, snapshot, shortestGame[0]);
  expect(unwrap(await room.record()).events).toHaveLength(2);
  await runInDurableObject(room, (_, { storage: { sql } }) => {
    // 前の版の片付けでも、作り直した表に保存した出来事を消せる。
    expect(sql.exec("DELETE FROM events").rowsWritten).toBe(2);
  });
});

test("期限が延びる手では早い Alarm を残し、鳴ったあと新しい期限に合わせる", async () => {
  const room = await createRoom("room-writes-later", 10_000);
  await prepareStart(room);
  expect(await runAlarmLikeProduction(room)).toBe(true);
  let snapshot = unwrap(await room.snapshot({ playerId: null }));
  const earlier = Date.now() + 10_000;
  expect(await readAlarm(room)).toBe(earlier);

  vi.setSystemTime(Date.now() + 500);
  const writes = await countStorageWrites(room, async () => {
    snapshot = await move(room, snapshot, shortestGame[0]);
  });
  const deadline = clockDeadline((snapshot.game as ReversiView).clock);
  expect(deadline).toBe(earlier + 500);
  assert(deadline !== null);
  expect(writes.alarmSets).toBe(0);
  expect(await readAlarm(room)).toBe(earlier);

  const record = unwrap(await room.record());
  vi.setSystemTime(earlier);
  expect(await runAlarmLikeProduction(room)).toBe(true);
  expect(unwrap(await room.record())).toEqual(record);
  expect(await readAlarm(room)).toBe(deadline);

  const wake = await countStorageWrites(room, async () => {
    await evictDurableObject(room);
    const restored = unwrap(await room.snapshot({ playerId: null }));
    expect(restored.pendingSeats).toEqual(snapshot.pendingSeats);
    expect((restored.game as ReversiView).clock).toEqual((snapshot.game as ReversiView).clock);
  });
  expect(wake.alarmSets).toBe(0);
  expect(await readAlarm(room)).toBe(deadline);

  await runInDurableObject(room, (_, { storage }) => storage.deleteAlarm());
  const repair = await countStorageWrites(room, async () => {
    await evictDurableObject(room);
    expect(unwrap(await room.snapshot({ playerId: null })).status).toBe("playing");
  });
  expect(repair.alarmSets).toBe(1);
  expect(await readAlarm(room)).toBe(deadline);

  // 復元した手番で続きが打て、その次の手番が時間切れになる。
  snapshot = await move(room, snapshot, shortestGame[1]);
  const nextDeadline = clockDeadline((snapshot.game as ReversiView).clock);
  assert(nextDeadline !== null);
  vi.setSystemTime(nextDeadline);
  expect(await runAlarmLikeProduction(room)).toBe(true);
  expect(unwrap(await room.snapshot({ playerId: null })).status).toBe("waiting");
  const archived = await env.DB.prepare(
    "SELECT events FROM matches JOIN match_events ON match_id = id WHERE room_id = ?",
  )
    .bind(room.id.name)
    .first<string>("events");
  assert(archived !== null);
  expect(JSON.parse(archived).at(-1)).toEqual({
    type: "forfeited",
    at: nextDeadline,
    seat: snapshot.pendingSeats[0],
    reason: "timeout",
  });
});

test("CPU の手番が時計の期限より早ければ Alarm を掛け直す", async () => {
  const room = await createRoom("room-writes-cpu", 10_000, true);
  setRoomRandomForTest(() => 0.999);
  await prepareStart(room, [hostId]);
  expect(await runAlarmLikeProduction(room)).toBe(true);
  const snapshot = unwrap(await room.snapshot({ playerId: hostId }));
  expect(snapshot.pendingSeats).toEqual([snapshot.yourSeat]);
  expect(await readAlarm(room)).toBe(Date.now() + 10_000);
  const [square] = (snapshot.game as FourReversiView).legalMoves;
  assert(square !== undefined);
  const writes = await countStorageWrites(room, () => move(room, snapshot, [square.x, square.y]));
  expect(writes.alarmSets).toBe(1);
  expect(await readAlarm(room)).toBe(Date.now());
});

test("Alarm を掛け損ねたら、次の機会に必ず掛け直す", async () => {
  const room = await createRoom("room-writes-alarm-failed", 10_000, true);
  setRoomRandomForTest(() => 0.999);
  await prepareStart(room, [hostId]);
  expect(await runAlarmLikeProduction(room)).toBe(true);
  const snapshot = unwrap(await room.snapshot({ playerId: hostId }));
  const deadline = Date.now() + 10_000;
  expect(await readAlarm(room)).toBe(deadline);

  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  onTestFinished(() => log.mockRestore());
  await runInDurableObject(room, (_, { storage }) => {
    const proto = Object.getPrototypeOf(storage) as DurableObjectStorage;
    const original = proto.setAlarm;
    proto.setAlarm = function () {
      proto.setAlarm = original;
      return Promise.reject(new Error("Alarm を書けない"));
    };
  });
  const [square] = (snapshot.game as FourReversiView).legalMoves;
  assert(square !== undefined);
  // CPU の手番の時刻（1 秒後）を掛けようとして失敗し、Alarm は前の期限のまま残る。
  const movedAt = Date.now();
  await move(room, snapshot, [square.x, square.y]);
  await vi.waitFor(() => expect(log).toHaveBeenCalled());
  expect(await readAlarm(room)).toBe(deadline);

  // 失敗した時刻を掛けたものと見なさず、次の機会（席の人のつなぎ直し）で掛け直す。
  const writes = await countStorageWrites(room, async () => {
    const { ticket } = unwrap(await room.issueTicket({ playerId: hostId }));
    const { webSocket } = await room.fetch("https://example.com/", {
      headers: { Upgrade: "websocket", ...ticketProtocolHeaders(ticket) },
    });
    assert(webSocket);
    webSocket.accept();
    onTestFinished(() => webSocket.close(1000));
  });
  expect(writes.alarmSets).toBe(1);
  expect(await readAlarm(room)).toBe(movedAt);
});
