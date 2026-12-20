import { assert, expect, test, vi } from "vitest";
import type { AnyGame } from "../src/games.ts";
import {
  actInRoom,
  createRoom,
  joinRoom,
  leaveRoom,
  passDeadline,
  readRecord,
  readSnapshot,
  startRoom,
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
  const started = changedRoom(startRoom(ready, "host", ctx, "match-id"));
  const onDeadline = vi.fn<AnyGame["onDeadline"]>(() => []);
  const room = { ...started, game: { ...started.game, nextDeadline: () => 100, onDeadline } };
  const snapshot = readSnapshot(room, null);
  assert(snapshot.ok);

  expect(passDeadline(room, ctx)).toEqual({ ok: true, value: { snapshot: snapshot.value } });
  expect(onDeadline).toHaveBeenCalledWith(room.state, ctx);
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

  const started = startRoom(ready, "host", ctx, "match-id");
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
  expect(startRoom(room, "host", ctx, "match-id")).toEqual(alreadyStarted);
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
