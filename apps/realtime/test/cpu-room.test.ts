import { ticketProtocolHeaders } from "./socket-headers.ts";
import { evictDurableObject, runInDurableObject } from "cloudflare:test";
import { runAlarmLikeProduction, startReadyMatch } from "./alarm.ts";
import { env, exports } from "cloudflare:workers";
import { fourGomoku } from "@tetraboard/four-gomoku";
import { fourReversi } from "@tetraboard/four-reversi";
import { fourShogi } from "@tetraboard/four-shogi";
import { seededRandom } from "@tetraboard/game-core";
import { gomoku } from "@tetraboard/gomoku";
import { reversi } from "@tetraboard/reversi";
import { shogi } from "@tetraboard/shogi";
import type { GameRoomRpc, RoomResult } from "@tetraboard/realtime-api";
import { afterEach, assert, expect, test, vi } from "vitest";
import { findGame } from "../src/games.ts";
import { setRoomRandomForTest } from "../src/room/random.ts";

type Room = DurableObjectStub & GameRoomRpc;
const hostId = "host";
const human = { kind: "human", playerId: hostId };
const cpu = { kind: "cpu", level: 1 };

function unwrap<T>(result: RoomResult<T>): T {
  assert(result.ok, JSON.stringify(result));
  return result.value;
}

function refusal(code: string) {
  return { ok: false, error: { code } };
}

function freezeTime() {
  // workerd の実時間では発火させず、各テストで Alarm を起こす。
  const now = Date.now() + 10 * 60_000;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
  return now;
}

afterEach(() => {
  setRoomRandomForTest();
  vi.useRealTimers();
});

// CPU を出さないゲームは名前で持たず、ルームの登録に CPU があるかどうかから導く（ADR 0041 の決定 5）。
const gamesWithoutCpu = [fourGomoku, fourReversi, fourShogi, gomoku, reversi, shogi]
  .map(({ id }) => id)
  .filter((id) => findGame(id)?.cpu === undefined);

test.each(gamesWithoutCpu)("%s のルームでは CPU を座らせられない", async (gameId) => {
  const roomId = `${gameId}-cpu-unavailable`;
  const room: Room = exports.GameRoom.getByName(roomId);
  unwrap(await room.create({ name: "ルーム", roomId, gameId, hostId }));
  expect(await room.addCpu({ playerId: hostId, level: 1 })).toEqual(refusal("cpu_unavailable"));
});

test("ホストだけが対局前に CPU の席を変更できる", async () => {
  const roomId = "cpu-permissions";
  const room: Room = exports.GameRoom.getByName(roomId);
  const input = { name: "ルーム", roomId, gameId: fourReversi.id, hostId };
  for (const cpuMoveDelayMs of [-1, 10001, 0.5]) {
    expect(await room.create({ ...input, cpuMoveDelayMs })).toEqual(
      refusal("invalid_cpu_move_delay"),
    );
  }
  unwrap(await room.create(input));
  expect(await room.addCpu({ playerId: "guest", level: 1 })).toEqual(refusal("not_host"));
  expect(await room.removeCpu({ playerId: "guest", seat: 1 })).toEqual(refusal("not_host"));
  expect(await room.addCpu({ playerId: hostId, level: "1" })).toEqual(refusal("invalid_cpu_level"));
  expect(await room.addCpu({ playerId: hostId, seat: 4, level: 1 })).toEqual(
    refusal("invalid_seat"),
  );
  expect(unwrap(await room.addCpu({ playerId: hostId, level: 1 })).seats).toEqual([
    cpu,
    null,
    null,
    null,
  ]);
  expect(unwrap(await room.addCpu({ playerId: hostId, level: 2 })).seats).toEqual([
    cpu,
    { kind: "cpu", level: 2 },
    null,
    null,
  ]);
  unwrap(await room.addCpu({ playerId: hostId, level: 1 }));
  unwrap(await room.addCpu({ playerId: hostId, level: 1 }));
  expect(await room.ready({ playerId: hostId, ready: true })).toEqual(refusal("not_seated"));
  expect(unwrap(await room.snapshot({ playerId: hostId }))).toMatchObject({
    readySeats: [0, 1, 2, 3],
    startsAt: null,
  });
  expect(await room.addCpu({ playerId: hostId, level: 1 })).toEqual(refusal("room_full"));
  expect(unwrap(await room.removeCpu({ playerId: hostId, seat: 0 })).seats).toEqual([
    null,
    { kind: "cpu", level: 2 },
    cpu,
    cpu,
  ]);
  expect(await room.removeCpu({ playerId: hostId, seat: 0 })).toEqual(refusal("not_cpu_seat"));
  unwrap(await room.join({ playerId: hostId }));
  expect(await room.removeCpu({ playerId: hostId, seat: 0 })).toEqual(refusal("not_cpu_seat"));
  expect(await room.addCpu({ playerId: hostId, seat: 0, level: 1 })).toEqual(refusal("seat_taken"));
  await startReadyMatch(room, hostId);
  expect(await room.addCpu({ playerId: hostId, level: 1 })).toEqual(refusal("already_started"));
  expect(await room.removeCpu({ playerId: hostId, seat: 1 })).toEqual(refusal("already_started"));
});

async function startFourReversi(roomId: string, cpuMoveDelayMs?: number) {
  const room: Room = exports.GameRoom.getByName(roomId);
  setRoomRandomForTest(() => 0.999); // 黒の席を 0 にして、最初の手を CPU に渡す。
  unwrap(
    await room.create({
      name: "ルーム",
      roomId,
      gameId: fourReversi.id,
      hostId,
      ...(cpuMoveDelayMs === undefined ? {} : { cpuMoveDelayMs }),
      settings: { mode: "singles", timeControl: { mainMs: 1000, byoyomiMs: 500 } },
    }),
  );
  for (let i = 0; i < 3; i++) unwrap(await room.addCpu({ playerId: hostId, level: 1 }));
  unwrap(await room.join({ playerId: hostId }));
  await startReadyMatch(room, hostId);
  expect(unwrap(await room.snapshot({ playerId: null })).pendingSeats).toEqual([0]);
  return room;
}

function readAlarm(room: Room) {
  return runInDurableObject(room, (_, { storage }) => storage.getAlarm());
}

test("CPU は既定の 1 秒を待ち、早く鳴った Alarm では打たない", async () => {
  const now = freezeTime();
  const room = await startFourReversi("cpu-delay");
  await runAlarmLikeProduction(room);
  const record = unwrap(await room.record());
  expect(await readAlarm(room)).toBe(now + 1000);
  vi.setSystemTime(now + 999);
  expect(await runAlarmLikeProduction(room)).toBe(true);
  expect(unwrap(await room.record())).toEqual(record);
  expect(await readAlarm(room)).toBe(now + 1000);
  vi.setSystemTime(now + 1000);
  expect(await runAlarmLikeProduction(room)).toBe(true);
  expect(unwrap(await room.record()).events).toHaveLength(record.events.length + 1);
});

test("同時刻に CPU が打てても、時計の期限を先に処理する", async () => {
  const now = freezeTime();
  const room = await startFourReversi("cpu-deadline", 1500);
  const before = unwrap(await room.record());
  vi.setSystemTime(now + 1500);
  expect(await runAlarmLikeProduction(room)).toBe(true);
  const playing = unwrap(await room.snapshot({ playerId: null }));
  expect(playing.status).toBe("playing");
  expect(playing.pendingSeats).not.toContain(0);
  expect(unwrap(await room.record()).events.slice(before.events.length)).toEqual([
    expect.objectContaining({ type: "forfeited", seat: 0, reason: "timeout" }),
  ]);
});

test("追い出されて起き直したら待ち時間を延ばさず CPU が打つ", async () => {
  const now = freezeTime();
  const roomId = "cpu-evict";
  const room = await startFourReversi(roomId);
  const before = unwrap(await room.record());
  await evictDurableObject(room);
  const restored: Room = exports.GameRoom.getByName(roomId);
  expect(unwrap(await restored.snapshot({ playerId: hostId })).seats).toEqual([
    cpu,
    cpu,
    cpu,
    human,
  ]);
  expect(await readAlarm(restored)).toBe(now);
  expect(await runAlarmLikeProduction(restored)).toBe(true);
  expect(unwrap(await restored.record()).events).toHaveLength(before.events.length + 1);
});

test("人間 1 人と CPU Lv1 3 席で四人将棋を終局し、D1 に保存する", { timeout: 10_000 }, async () => {
  freezeTime();
  const random = vi.fn<() => number>(seededRandom(1));
  setRoomRandomForTest(random);
  const roomId = "cpu-four-shogi-singles";
  const room: Room = exports.GameRoom.getByName(roomId);
  unwrap(
    await room.create({ name: "ルーム", roomId, gameId: fourShogi.id, hostId, cpuMoveDelayMs: 0 }),
  );
  unwrap(await room.join({ playerId: hostId }));
  for (let i = 0; i < 3; i++) unwrap(await room.addCpu({ playerId: hostId, level: 1 }));
  let snapshot = await startReadyMatch(room, hostId);
  const { ticket } = unwrap(await room.issueTicket({ playerId: hostId }));
  const { webSocket } = await room.fetch("https://example.com/", {
    headers: { Upgrade: "websocket", ...ticketProtocolHeaders(ticket) },
  });
  assert(webSocket);
  webSocket.accept();
  // 席の抽選がテストと同じモジュールの乱数を使うことを確かめる。
  expect(random).toHaveBeenCalledTimes(3);
  while (!snapshot.pendingSeats.includes(0)) {
    assert(await runAlarmLikeProduction(room));
    snapshot = unwrap(await room.snapshot({ playerId: hostId }));
  }
  const proposed = unwrap(
    await room.act({ playerId: hostId, action: { type: "draw", proposed: true } }),
  );
  expect(proposed.status).toBe("playing");
  snapshot = unwrap(await room.resign({ playerId: hostId }));
  expect(snapshot.status).toBe("playing");

  expect(snapshot.pendingSeats).not.toContain(0);
  for (let moves = 0; moves < 3; moves++) {
    const before = unwrap(await room.record()).events.length;
    assert(await runAlarmLikeProduction(room));
    expect(unwrap(await room.record()).events.slice(before)).toEqual([
      expect.objectContaining({ type: "played" }),
    ]);
  }
  snapshot = unwrap(await room.snapshot({ playerId: hostId }));
  while (snapshot.status === "playing") {
    expect(snapshot.pendingSeats).not.toContain(0);
    assert(await runAlarmLikeProduction(room));
    snapshot = unwrap(await room.snapshot({ playerId: hostId }));
  }
  expect(snapshot.status).toBe("waiting");
  const match = await env.DB.prepare(
    "SELECT events, outcome_detail FROM matches JOIN match_events ON match_id = id WHERE room_id = ?",
  )
    .bind(roomId)
    .first<{ events: string; outcome_detail: string }>();
  assert(match);
  expect(JSON.parse(match.outcome_detail)).toMatchObject({
    reason: "last_player",
    eliminations: expect.arrayContaining([
      expect.objectContaining({ seat: 0, reason: "resigned" }),
    ]),
  });
  expect(random.mock.calls.length).toBeGreaterThan(3);
  expect(JSON.parse(match.events)).toHaveLength(100);
  const { results } = await env.DB.prepare(
    "SELECT seat, kind, account_id, cpu_level FROM match_players JOIN matches ON match_id = id WHERE room_id = ? ORDER BY seat",
  )
    .bind(roomId)
    .all();
  expect(results).toEqual([
    { seat: 0, kind: "human", account_id: hostId, cpu_level: null },
    ...[1, 2, 3].map((seat) => ({ seat, kind: "cpu", account_id: null, cpu_level: "1" })),
  ]);
  webSocket.close(1000);
});

test("人間 1 人と CPU Lv1 3 席で四人リバーシのダブルスを終局し、D1 に保存する", async () => {
  freezeTime();
  setRoomRandomForTest(seededRandom(1));
  const roomId = "cpu-four-reversi-doubles";
  const room: Room = exports.GameRoom.getByName(roomId);
  unwrap(
    await room.create({
      name: "ルーム",
      roomId,
      gameId: fourReversi.id,
      hostId,
      cpuMoveDelayMs: 0,
      settings: { ...fourReversi.defaultSettings, mode: "doubles" },
    }),
  );
  unwrap(await room.join({ playerId: hostId }));
  for (let i = 0; i < 3; i++) unwrap(await room.addCpu({ playerId: hostId, level: 1 }));
  let snapshot = await startReadyMatch(room, hostId);
  // この抽選では黒・白・赤が CPU で、青の人間の手番までに全 CPU が打つ。
  for (const seat of [2, 1, 3]) {
    expect(snapshot.pendingSeats).toEqual([seat]);
    assert(await runAlarmLikeProduction(room));
    snapshot = unwrap(await room.snapshot({ playerId: hostId }));
  }
  expect(snapshot.pendingSeats).toEqual([0]);
  const finished = unwrap(await room.resign({ playerId: hostId }));
  expect(finished.status).toBe("finished");
  expect(finished.outcome?.detail).toMatchObject({
    reason: "team_eliminated",
    mode: "doubles",
    eliminations: [{ seat: 0, reason: "resigned" }],
  });
  expect(finished.outcome?.placements).toEqual([
    { seat: 0, team: 1, rank: 2 },
    { seat: 1, team: 1, rank: 2 },
    { seat: 2, team: 0, rank: 1 },
    { seat: 3, team: 0, rank: 1 },
  ]);
  const record = unwrap(await room.record());
  expect(record.players).toEqual([human, cpu, cpu, cpu]);
  expect(record.events).toMatchObject([
    { type: "started" },
    { type: "placed", seat: 2 },
    { type: "placed", seat: 1 },
    { type: "placed", seat: 3 },
    { type: "forfeited", seat: 0, reason: "resigned" },
  ]);
  assert(await runAlarmLikeProduction(room));
  const match = await env.DB.prepare(
    "SELECT game_id, outcome_detail FROM matches WHERE room_id = ?",
  )
    .bind(roomId)
    .first<{ game_id: string; outcome_detail: string }>();
  assert(match);
  expect(match.game_id).toBe(fourReversi.id);
  expect(JSON.parse(match.outcome_detail)).toEqual(finished.outcome?.detail);
  const { results } = await env.DB.prepare(
    "SELECT seat, kind, team, rank, cpu_level FROM match_players JOIN matches ON match_id = id WHERE room_id = ? ORDER BY seat",
  )
    .bind(roomId)
    .all();
  expect(results).toEqual([
    { seat: 0, kind: "human", team: 1, rank: 2, cpu_level: null },
    { seat: 1, kind: "cpu", team: 1, rank: 2, cpu_level: "1" },
    { seat: 2, kind: "cpu", team: 0, rank: 1, cpu_level: "1" },
    { seat: 3, kind: "cpu", team: 0, rank: 1, cpu_level: "1" },
  ]);
});

test("人間が退室したあと、CPU だけで終局し、保存してルームを削除する", async () => {
  freezeTime();
  setRoomRandomForTest(seededRandom(1));
  const roomId = "cpu-four-reversi-singles";
  const room: Room = exports.GameRoom.getByName(roomId);
  unwrap(
    await room.create({
      name: "ルーム",
      roomId,
      gameId: fourReversi.id,
      hostId,
      cpuMoveDelayMs: 0,
    }),
  );
  unwrap(await room.join({ playerId: hostId }));
  for (let i = 0; i < 3; i++) unwrap(await room.addCpu({ playerId: hostId, level: 1 }));
  let snapshot = await startReadyMatch(room, hostId);
  while (!snapshot.pendingSeats.includes(0)) {
    assert(await runAlarmLikeProduction(room));
    snapshot = unwrap(await room.snapshot({ playerId: hostId }));
  }
  snapshot = unwrap(await room.leave({ playerId: hostId }));
  expect(snapshot).toMatchObject({ status: "playing", hostId, yourSeat: null, leftSeats: [0] });
  expect(snapshot.seats).toEqual([human, cpu, cpu, cpu]);

  for (let turn = 0; turn < 100; turn++) {
    assert(await runAlarmLikeProduction(room));
    const current = await room.snapshot({ playerId: hostId });
    if (!current.ok) break;
    expect(current.value.status).toBe("playing");
    expect(current.value.pendingSeats).not.toContain(0);
  }
  expect(await room.snapshot({ playerId: null })).toEqual(refusal("room_not_found"));
  const saved = await env.DB.prepare(
    "SELECT outcome_detail, events FROM matches JOIN match_events ON match_id = id WHERE room_id = ?",
  )
    .bind(roomId)
    .first<{ outcome_detail: string; events: string }>();
  assert(saved);
  expect(JSON.parse(saved.outcome_detail)).toMatchObject({
    mode: "singles",
    eliminations: [{ seat: 0, reason: "left" }],
  });
  const events = JSON.parse(saved.events) as { type: string; seat?: number }[];
  expect(events.filter(({ type, seat }) => type === "placed" && seat === 0)).toEqual([]);
  expect(events.filter(({ type }) => type === "placed").length).toBeGreaterThan(10);
  expect(
    await env.DB.prepare("SELECT room_id FROM open_rooms WHERE room_id = ?").bind(roomId).first(),
  ).toBeNull();
});
