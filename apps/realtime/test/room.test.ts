import { assert, expect, test, vi } from "vitest";
import type { AnyGame } from "../src/games.ts";
import {
  actInRoom,
  createRoom,
  disconnectDeadline,
  joinRoom,
  leaveRoom,
  passDeadline,
  passDisconnect,
  readRecord,
  readSnapshot,
  renameRoom,
  startRoom,
  setReady,
  updateCountdown,
  type RoomDecision,
} from "../src/room/room.ts";

// Workers の setupFiles で読み込まれたゲーム登録表にもモックを適用する。
vi.hoisted(() => vi.resetModules());

vi.mock("../src/games.ts", () => {
  const game: AnyGame = {
    id: "test-game",
    rulesVersion: 1,
    seats: { min: 2, max: 2 },
    rating: "elo",
    defaultSettings: {},
    parseSettings: () => null,
    parseAction: (action) => action,
    initialState: () => ({ moves: 0 }),
    setup: () => [],
    apply: (state) => state,
    pendingSeats: () => [0, 1],
    decide: () => ({ ok: true, events: [] }),
    forfeit: () => [],
    nextDeadline: () => null,
    onDeadline: () => [],
    outcome: () => null,
    view: (state) => state,
  };
  return { findGame: (id: string) => (id === game.id ? game : null) };
});

test("期限に達しても出来事が空なら観戦者のスナップショットだけを返す", () => {
  const ctx = { now: 100, random: () => 0 };
  const created = changedRoom(
    createRoom(null, { name: "ルーム", roomId: "test-room", gameId: "test-game", hostId: "host" }),
  );
  const joined = changedRoom(joinRoom(created, { playerId: "host" }, ctx.now));
  const ready = changedRoom(joinRoom(joined, { playerId: "guest" }, ctx.now));
  const started = changedRoom(startPreparedRoom(ready, ctx));
  const onDeadline = vi.fn<AnyGame["onDeadline"]>(() => []);
  const room = { ...started, game: { ...started.game, nextDeadline: () => 100, onDeadline } };
  const snapshot = readSnapshot(room, null);
  assert(snapshot.ok);

  expect(passDeadline(room, ctx)).toEqual({ ok: true, value: { snapshot: snapshot.value } });
  expect(onDeadline).toHaveBeenCalledWith(room.state, ctx);
});

test("ルーム名を変え、観戦者の見え方を返す", () => {
  const room = changedRoom(
    createRoom(null, {
      name: "前の名前",
      roomId: "test-room",
      gameId: "test-game",
      hostId: "host",
    }),
  );
  const renamed = renameRoom(room, "新しい名前");
  assert(renamed.ok);
  expect(renamed.value.snapshot).toMatchObject({ name: "新しい名前", yourSeat: null });
  expect(renamed.value.change?.write.kind).toBe("rename");
  expect(renameRoom(changedRoom(renamed), "新しい名前")).toEqual({
    ok: true,
    value: { snapshot: renamed.value.snapshot },
  });
});

test("ルームがなければ名前を変えられない", () => {
  expect(renameRoom(null, "新しい名前")).toEqual({ ok: false, error: { code: "room_not_found" } });
});

test("ルーム名の形を通らない名前には変えられない", () => {
  const room = changedRoom(
    createRoom(null, {
      name: "前の名前",
      roomId: "test-room",
      gameId: "test-game",
      hostId: "host",
    }),
  );
  for (const name of ["", "https://example.com", "改行\nあり", "あ".repeat(21)]) {
    expect(renameRoom(room, name)).toEqual({ ok: false, error: { code: "invalid_room_name" } });
  }
});

function changedRoom(decision: RoomDecision) {
  assert(decision.ok);
  const { change } = decision.value;
  assert(change !== undefined);
  return change.room;
}

test("開始の出来事が空でも対局を始め、参加者を棋譜に残す", () => {
  const ctx = { now: 0, random: () => 0 };
  const created = changedRoom(
    createRoom(null, { name: "ルーム", roomId: "test-room", gameId: "test-game", hostId: "host" }),
  );
  const joined = changedRoom(joinRoom(created, { playerId: "host" }, ctx.now));
  const ready = changedRoom(joinRoom(joined, { playerId: "guest" }, ctx.now));

  const started = startPreparedRoom(ready, ctx);
  assert(started.ok);
  expect(started.value.snapshot).toMatchObject({
    status: "playing",
    pendingSeats: [0, 1],
    game: { moves: 0 },
    outcome: null,
  });
  expect(started.value.change?.write).toEqual({
    kind: "start",
    matchId: "match-id",
    previousCount: 0,
    eventsJson: [],
  });
  const room = changedRoom(started);
  const alreadyStarted = { ok: false, error: { code: "already_started" } };
  expect(startRoom(room, ctx, "match-id")).toBeNull();
  expect(joinRoom(room, { playerId: "guest" }, ctx.now)).toEqual(alreadyStarted);
  expect(actInRoom(room, "guest", {}, ctx)).toEqual({
    ok: true,
    value: { snapshot: { ...started.value.snapshot, yourSeat: 1 } },
  });
  expect(readRecord(room)).toEqual({
    ok: true,
    value: {
      gameId: "test-game",
      rulesVersion: 1,
      settings: {},
      seatCount: 2,
      events: [],
      players: [
        { kind: "human", playerId: "host" },
        { kind: "human", playerId: "guest" },
      ],
    },
  });
  // 脱落済みの席では、規則が出来事を返さなくても退室と引き継ぎを保存する。
  const left = changedRoom(leaveRoom(room, "host", ctx));
  expect(left.values.hostId).toBe("guest");
  expect(left.seats).toEqual(room.seats);
  expect(left.leftSeats.has(0)).toBe(true);
  expect(left.events).toEqual(room.events);
});

test("切断から 60 秒で脱落を処理し、同じ対局では 2 度処理しない", () => {
  const ctx = { now: 60_100, random: () => 0 };
  const ready = readyRoom();
  const started = changedRoom(startPreparedRoom(ready, ctx));
  const forfeit = vi.fn<AnyGame["forfeit"]>(() => []);
  const room = { ...started, disconnectedAt: [100, null], game: { ...started.game, forfeit } };
  expect(disconnectDeadline(room)).toBe(ctx.now);
  expect(passDisconnect(room, { ...ctx, now: ctx.now - 1 })).toBeNull();
  const decision = passDisconnect(room, ctx);
  assert(decision !== null);
  const dropped = changedRoom(decision);
  expect(forfeit).toHaveBeenCalledExactlyOnceWith(room.state, 0, "disconnected", ctx);
  expect(dropped.seats).toEqual(room.seats);
  expect(dropped.leftSeats.size).toBe(0);
  expect(dropped.droppedSeats.has(0)).toBe(true);
  expect(disconnectDeadline(dropped)).toBeNull();
  expect(passDisconnect(dropped, ctx)).toBeNull();
  expect(passDisconnect({ ...room, disconnectedAt: [null, null] }, ctx)).toBeNull();
});

test("待機中から続く切断は、開始の時刻から 60 秒を数え直す", () => {
  const ctx = { now: 500_000, random: () => 0 };
  const ready = { ...readyRoom(), disconnectedAt: [100, null] };
  const started = changedRoom(startPreparedRoom(ready, ctx));
  expect(started.disconnectedAt).toEqual([ctx.now, null]);
  expect(started.droppedSeats.size).toBe(0);
  expect(disconnectDeadline(started)).toBe(ctx.now + 60_000);
  expect(passDisconnect(started, ctx)).toBeNull();
});

function readyRoom() {
  const created = changedRoom(
    createRoom(null, { name: "ルーム", roomId: "test-room", gameId: "test-game", hostId: "host" }),
  );
  const joined = changedRoom(joinRoom(created, { playerId: "host" }, 100));
  return changedRoom(joinRoom(joined, { playerId: "guest" }, 101));
}

test.each([false, true])("対局外の切断は 3 分で退室し、ホストが移る（終局後 %s）", (started) => {
  const ctx = { now: 180_100, random: () => 0 };
  const ready = readyRoom();
  const original = started ? changedRoom(startPreparedRoom(ready, ctx)) : ready;
  const room = {
    ...original,
    disconnectedAt: [100, null],
    game: { ...original.game, outcome: () => ({ placements: [], detail: null }) },
    droppedSeats: new Set([0]),
  };
  expect(disconnectDeadline(room)).toBe(ctx.now);
  expect(passDisconnect(room, { ...ctx, now: ctx.now - 1 })).toBeNull();
  const decision = passDisconnect(room, ctx);
  assert(decision !== null);
  const left = changedRoom(decision);
  expect(left.values.hostId).toBe("guest");
  expect(left.disconnectedAt[0]).toBeNull();
  expect(left.leftSeats.has(0)).toBe(started);
  expect(left.seats[0] === null).toBe(!started);
});

test("準備完了の条件が崩れた後に残った秒読みを消す", () => {
  const ctx = { now: 3100, random: () => 0 };
  const room = { ...readyRoom(), startsAt: 3000, readySeats: new Set([0]) };

  expect(startRoom(room, ctx, "match-id")).toBeNull();
  const updated = updateCountdown(room, ctx.now);
  expect(updated.startsAt).toBeNull();
  expect(readSnapshot(updated, "host")).toMatchObject({
    ok: true,
    value: { status: "waiting", readySeats: [0], startsAt: null },
  });
});

function startPreparedRoom(
  room: ReturnType<typeof readyRoom>,
  ctx: { now: number; random: () => number },
) {
  const now = ctx.now - 3000;
  const hostReady = changedRoom(setReady(room, { playerId: "host", ready: true }, now));
  const bothReady = changedRoom(setReady(hostReady, { playerId: "guest", ready: true }, now));
  const decision = startRoom(bothReady, ctx, "match-id");
  assert(decision !== null);
  return decision;
}
