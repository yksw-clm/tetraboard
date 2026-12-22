import { runInDurableObject } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import type { GameRoomRpc, RoomResult } from "@tetraboard/realtime-api";
import { reversi } from "@tetraboard/reversi";
import type { UsageDataPoint } from "@tetraboard/usage-events";
import { assert, expect, test, vi } from "vitest";
import { connect, humans, pendingPlayer, snapshot as roomSnapshot } from "./rated-room-fixture.ts";
import { runAlarmLikeProduction, startReadyMatch } from "./alarm.ts";

type Room = DurableObjectStub & GameRoomRpc;

const retention = 24 * 60 * 60 * 1000;

function unwrap<T>(result: RoomResult<T>): T {
  assert(result.ok, JSON.stringify(result));
  return result.value;
}

/** ルームの Durable Object のデータセットへの書き込みを集める。 */
async function watch(room: Room, fail = false) {
  return runInDurableObject(room, (instance) => {
    const dataset = (instance as unknown as { env: Env }).env.USAGE_EVENTS;
    assert(dataset, "手元とテストでは計測のデータセットがある");
    const spy = vi.spyOn(dataset, "writeDataPoint");
    if (fail) {
      spy.mockImplementation(() => {
        throw new Error("write failed");
      });
    }
    return spy;
  });
}

function names(spy: { mock: { calls: unknown[][] } }) {
  return spy.mock.calls.map(([point]) => (point as UsageDataPoint).blobs[0]);
}

function find(spy: { mock: { calls: unknown[][] } }, name: string) {
  const call = spy.mock.calls.find(([point]) => (point as UsageDataPoint).blobs[0] === name);
  assert(call, `${name} が書かれていない`);
  return call[0] as UsageDataPoint;
}

test("作成・着席・開始・終局を、ID を入れずに書く", async () => {
  const room: Room = exports.GameRoom.getByName("usage-flow");
  const spy = await watch(room);
  unwrap(
    await room.create({ name: "ルーム", roomId: "usage-flow", gameId: reversi.id, hostId: "host" }),
  );
  unwrap(await room.join({ playerId: "host" }));
  unwrap(await room.join({ playerId: "guest" }));
  const snapshot = await startReadyMatch(room, "host");
  const [seat] = snapshot.pendingSeats;
  assert(seat !== undefined);
  const occupant = snapshot.seats[seat];
  assert(occupant?.kind === "human");
  unwrap(await room.resign({ playerId: occupant.playerId }));
  expect(await runAlarmLikeProduction(room)).toBe(true);

  expect(names(spy)).toEqual([
    "room_created",
    "room_seated",
    "room_seated",
    "match_started",
    "match_ended",
  ]);
  expect(find(spy, "match_started")).toEqual({
    indexes: ["match_started"],
    blobs: ["match_started", reversi.id, "", ""],
    doubles: [2, 0, 0, 0, 0, 2, 0, 1, 0],
  });
  const ended = find(spy, "match_ended");
  expect(ended.doubles.slice(0, 2)).toEqual([2, 0]);
  expect(ended.doubles.slice(3)).toEqual([0, 0, 2, 0, 0, 0]);
  expect(ended.doubles[2]).toBeGreaterThanOrEqual(0);
  // ID を書かない。
  expect(JSON.stringify(spy.mock.calls)).not.toMatch(/host|guest|usage-flow/);
});

test("計測の前に作ったルームの対局は、最初の対局として数えない", async () => {
  const room: Room = exports.GameRoom.getByName("usage-before");
  unwrap(
    await room.create({
      name: "ルーム",
      roomId: "usage-before",
      gameId: reversi.id,
      hostId: "host",
    }),
  );
  // 作ったときの印がない（計測を入れる前に作った）ルームにする。
  await runInDurableObject(room, (_, { storage }) => storage.kv.delete("usage:created"));
  const spy = await watch(room);
  unwrap(await room.join({ playerId: "host" }));
  unwrap(await room.join({ playerId: "guest" }));
  await startReadyMatch(room, "host");
  expect(find(spy, "match_started").doubles[7]).toBe(0);
});

test("始まらずに片付けたルームを 1 度だけ数える", async () => {
  const room: Room = exports.GameRoom.getByName("usage-unstarted");
  const spy = await watch(room);
  unwrap(
    await room.create({
      name: "ルーム",
      roomId: "usage-unstarted",
      gameId: reversi.id,
      hostId: "host",
    }),
  );
  await runInDurableObject(room, (_, { storage }) => {
    const past = Date.now() - retention;
    storage.sql.exec("UPDATE room SET updated_at = ?, created_at = ?", past, past);
  });
  while (await runAlarmLikeProduction(room)) {
    // 片付けまで Alarm を進める。
  }
  expect(names(spy)).toEqual(["room_created", "room_closed_unstarted"]);
  expect(find(spy, "room_closed_unstarted").doubles[2]).toBeGreaterThanOrEqual(retention);
});

test("計測の書き込みに失敗しても、ルームの操作は成功する", async () => {
  const room: Room = exports.GameRoom.getByName("usage-failure");
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    await watch(room, true);
    unwrap(
      await room.create({
        name: "ルーム",
        roomId: "usage-failure",
        gameId: reversi.id,
        hostId: "host",
      }),
    );
    expect(unwrap(await room.join({ playerId: "host" })).seats[0]).toEqual({
      kind: "human",
      playerId: "host",
    });
    expect(log).toHaveBeenCalledWith(
      expect.objectContaining({ event: "usage_event_failed", entry: "room_seated" }),
    );
  } finally {
    log.mockRestore();
  }
});

test("レート戦は開始と終局だけを double9 = 1 で記録する", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    const roomId = "usage-rated";
    const room: Room = exports.GameRoom.getByName(roomId);
    const spy = await watch(room);
    unwrap(
      await room.createRated({
        roomId,
        gameId: reversi.id,
        settings: reversi.defaultSettings,
        seats: humans(2),
      }),
    );
    await connect(room, "p0");
    await connect(room, "p1");
    const { startsAt } = await roomSnapshot(room);
    assert(startsAt !== null);
    vi.setSystemTime(startsAt);
    await runAlarmLikeProduction(room);
    const playerId = pendingPlayer(await roomSnapshot(room));
    unwrap(await room.resign({ playerId }));
    await runAlarmLikeProduction(room);
    expect(names(spy)).toEqual(["match_started", "match_ended"]);
    expect(find(spy, "match_started").doubles.slice(7)).toEqual([0, 1]);
    expect(find(spy, "match_ended").doubles[8]).toBe(1);
  } finally {
    vi.useRealTimers();
  }
});

test("レート戦を始める前の退室は、取りやめの理由と戻した人数を 1 回だけ書く", async () => {
  const roomId = "usage-aborted";
  const room: Room = exports.GameRoom.getByName(roomId);
  const spy = await watch(room);
  unwrap(
    await room.createRated({
      roomId,
      gameId: reversi.id,
      settings: reversi.defaultSettings,
      seats: humans(2),
    }),
  );
  await connect(room, "p1");
  unwrap(await room.leave({ playerId: "p0" }));
  await runAlarmLikeProduction(room);
  expect(names(spy)).toEqual(["rated_aborted"]);
  const point = find(spy, "rated_aborted");
  expect(point.blobs).toEqual(["rated_aborted", "reversi", "", "left"]);
  expect(point.doubles[9]).toBe(1);
});
