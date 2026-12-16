import { assert, expect, test, vi } from "vitest";
import type { AnyGame } from "../src/games.ts";
import {
  actInRoom,
  createRoom,
  joinRoom,
  readRecord,
  startRoom,
  type RoomDecision,
} from "../src/room/room.ts";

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

function changedRoom(decision: RoomDecision) {
  assert(decision.ok);
  const { change } = decision.value;
  assert(change !== undefined);
  return change.room;
}

test("開始の出来事が空でも対局を始め、参加者を棋譜に残す", () => {
  const ctx = { now: 0, random: () => 0 };
  const created = changedRoom(createRoom(null, { gameId: "test-game", hostId: "host" }));
  const joined = changedRoom(joinRoom(created, { playerId: "host" }));
  const ready = changedRoom(joinRoom(joined, { playerId: "guest" }));

  const started = startRoom(ready, "host", ctx);
  assert(started.ok);
  expect(started.value.snapshot).toMatchObject({
    status: "playing",
    pendingSeats: [0, 1],
    game: { moves: 0 },
    outcome: null,
  });
  expect(started.value.change?.write).toEqual({ kind: "start", previousCount: 0, eventsJson: [] });
  const room = changedRoom(started);
  const alreadyStarted = { ok: false, error: { code: "already_started" } };
  expect(startRoom(room, "host", ctx)).toEqual(alreadyStarted);
  expect(joinRoom(room, { playerId: "guest" })).toEqual(alreadyStarted);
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
      players: ["host", "guest"],
    },
  });
});
