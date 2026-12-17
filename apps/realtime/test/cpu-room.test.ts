import { evictDurableObject, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { fourShogi, type FourShogiView } from "@tetraboard/four-shogi";
import type { GameRoomRpc, RoomResult } from "@tetraboard/realtime-api";
import { reversi, type ReversiView } from "@tetraboard/reversi";
import { afterEach, assert, expect, test, vi } from "vitest";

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

afterEach(() => vi.useRealTimers());

test("ホストだけが対局前に CPU の席を変更できる", async () => {
  const roomId = "cpu-permissions";
  const room: Room = exports.GameRoom.getByName(roomId);
  const input = { roomId, gameId: reversi.id, hostId };
  for (const cpuMoveDelayMs of [-1, 10001, 0.5]) {
    expect(await room.create({ ...input, cpuMoveDelayMs })).toEqual(
      refusal("invalid_cpu_move_delay"),
    );
  }
  unwrap(await room.create(input));
  expect(await room.addCpu({ playerId: "guest", level: 1 })).toEqual(refusal("not_host"));
  expect(await room.removeCpu({ playerId: "guest", seat: 1 })).toEqual(refusal("not_host"));
  expect(await room.addCpu({ playerId: hostId, level: "1" })).toEqual(refusal("invalid_cpu_level"));
  expect(await room.addCpu({ playerId: hostId, seat: 2, level: 1 })).toEqual(
    refusal("invalid_seat"),
  );
  expect(unwrap(await room.addCpu({ playerId: hostId, level: 1 })).seats).toEqual([cpu, null]);
  expect(unwrap(await room.addCpu({ playerId: hostId, level: 2 })).seats).toEqual([
    cpu,
    { kind: "cpu", level: 2 },
  ]);
  expect(await room.start({ playerId: hostId })).toEqual(refusal("no_humans_seated"));
  expect(await room.addCpu({ playerId: hostId, level: 1 })).toEqual(refusal("room_full"));
  expect(unwrap(await room.removeCpu({ playerId: hostId, seat: 0 })).seats).toEqual([
    null,
    { kind: "cpu", level: 2 },
  ]);
  expect(await room.removeCpu({ playerId: hostId, seat: 0 })).toEqual(refusal("not_cpu_seat"));
  unwrap(await room.join({ playerId: hostId }));
  expect(await room.removeCpu({ playerId: hostId, seat: 0 })).toEqual(refusal("not_cpu_seat"));
  expect(await room.addCpu({ playerId: hostId, seat: 0, level: 1 })).toEqual(refusal("seat_taken"));
  unwrap(await room.start({ playerId: hostId }));
  expect(await room.addCpu({ playerId: hostId, level: 1 })).toEqual(refusal("already_started"));
  expect(await room.removeCpu({ playerId: hostId, seat: 1 })).toEqual(refusal("already_started"));
});

async function startReversi(roomId: string, cpuMoveDelayMs?: number) {
  const room: Room = exports.GameRoom.getByName(roomId);
  unwrap(
    await room.create({
      roomId,
      gameId: reversi.id,
      hostId,
      ...(cpuMoveDelayMs === undefined ? {} : { cpuMoveDelayMs }),
      settings: { timeControl: { mainMs: 1000, byoyomiMs: 500 } },
    }),
  );
  unwrap(await room.addCpu({ playerId: hostId, level: 1 }));
  unwrap(await room.join({ playerId: hostId }));
  const started = unwrap(await room.start({ playerId: hostId }));
  if (started.pendingSeats[0] === started.yourSeat) {
    const [square] = (started.game as ReversiView).legalMoves;
    assert(square);
    unwrap(await room.act({ playerId: hostId, action: { type: "place", ...square } }));
  }
  expect(unwrap(await room.snapshot({ playerId: null })).pendingSeats).toEqual([0]);
  return room;
}

function readAlarm(room: Room) {
  return runInDurableObject(room, (_, { storage }) => storage.getAlarm());
}

test("CPU は既定の 1 秒を待ち、早く鳴った Alarm では打たない", async () => {
  const now = freezeTime();
  const room = await startReversi("cpu-delay");
  const record = unwrap(await room.record());
  expect(await readAlarm(room)).toBe(now + 1000);
  vi.setSystemTime(now + 999);
  expect(await runDurableObjectAlarm(room)).toBe(true);
  expect(unwrap(await room.record())).toEqual(record);
  expect(await readAlarm(room)).toBe(now + 1000);
  vi.setSystemTime(now + 1000);
  expect(await runDurableObjectAlarm(room)).toBe(true);
  expect(unwrap(await room.record()).events).toHaveLength(record.events.length + 1);
});

test("同時刻に CPU が打てても、時計の期限を先に処理する", async () => {
  const now = freezeTime();
  const room = await startReversi("cpu-deadline", 1500);
  const before = unwrap(await room.record());
  vi.setSystemTime(now + 1500);
  expect(await runDurableObjectAlarm(room)).toBe(true);
  const finished = unwrap(await room.snapshot({ playerId: null }));
  expect(finished.outcome?.placements).toContainEqual({ seat: 0, rank: 2 });
  expect(unwrap(await room.record()).events.slice(before.events.length)).toEqual([
    expect.objectContaining({ type: "forfeited", seat: 0, reason: "timeout" }),
  ]);
});

test("追い出されて起き直したら待ち時間を延ばさず CPU が打つ", async () => {
  const now = freezeTime();
  const roomId = "cpu-evict";
  const room = await startReversi(roomId);
  const before = unwrap(await room.record());
  await evictDurableObject(room);
  const restored: Room = exports.GameRoom.getByName(roomId);
  expect(unwrap(await restored.snapshot({ playerId: hostId })).seats).toEqual([cpu, human]);
  expect(await readAlarm(restored)).toBe(now);
  expect(await runDurableObjectAlarm(restored)).toBe(true);
  expect(unwrap(await restored.record()).events).toHaveLength(before.events.length + 1);
});

test("合意の引分は成立せず、人間の投了後にも CPU が 1 手ずつ進める", async () => {
  freezeTime();
  const roomId = "cpu-only-after-resignation";
  const room: Room = exports.GameRoom.getByName(roomId);
  unwrap(await room.create({ roomId, gameId: fourShogi.id, hostId, cpuMoveDelayMs: 0 }));
  unwrap(await room.join({ playerId: hostId }));
  for (let i = 0; i < 3; i++) unwrap(await room.addCpu({ playerId: hostId, level: 1 }));
  let snapshot = unwrap(await room.start({ playerId: hostId }));
  while (!snapshot.pendingSeats.includes(0)) {
    assert(await runDurableObjectAlarm(room));
    snapshot = unwrap(await room.snapshot({ playerId: hostId }));
  }
  const proposed = unwrap(
    await room.act({ playerId: hostId, action: { type: "draw", proposed: true } }),
  );
  expect(proposed.status).toBe("playing");
  const resigned = unwrap(await room.resign({ playerId: hostId }));
  expect(resigned.status).toBe("playing");
  expect(resigned.pendingSeats).not.toContain(0);
  for (let moves = 0; moves < 3; moves++) {
    const before = unwrap(await room.record()).events.length;
    expect(await runDurableObjectAlarm(room)).toBe(true);
    const events = unwrap(await room.record()).events.slice(before);
    expect(events).toEqual([expect.objectContaining({ type: "played" })]);
  }
});

test(
  "人間 1 人と CPU Lv1 3 席で四人将棋を終局し、D1 に保存する",
  { timeout: 300_000 },
  async () => {
    freezeTime();
    const roomId = "cpu-four-shogi-singles";
    const room: Room = exports.GameRoom.getByName(roomId);
    unwrap(await room.create({ roomId, gameId: fourShogi.id, hostId, cpuMoveDelayMs: 0 }));
    unwrap(await room.join({ playerId: hostId }));
    for (let i = 0; i < 3; i++) unwrap(await room.addCpu({ playerId: hostId, level: 1 }));
    let snapshot = unwrap(await room.start({ playerId: hostId }));
    const cpuDefinition = fourShogi.cpu;
    assert(cpuDefinition);
    let seed = 1;
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 2 ** 32;
    };
    while (snapshot.status === "playing") {
      if (snapshot.pendingSeats.includes(0)) {
        const action = cpuDefinition.choose(snapshot.game as FourShogiView, 0, 1, random);
        assert(action !== null);
        snapshot = unwrap(await room.act({ playerId: hostId, action, version: snapshot.version }));
      } else {
        assert(await runDurableObjectAlarm(room));
        snapshot = unwrap(await room.snapshot({ playerId: hostId }));
      }
    }
    expect(snapshot.status).toBe("finished");
    expect(snapshot.outcome?.placements).toHaveLength(4);
    expect(unwrap(await room.record()).players).toEqual([human, cpu, cpu, cpu]);
    // 人間の手で終局した場合は保存用の Alarm が残っている。
    if ((await readAlarm(room)) === Date.now()) assert(await runDurableObjectAlarm(room));
    const { results } = await env.DB.prepare(
      "SELECT seat, kind, account_id, cpu_level FROM match_players JOIN matches ON match_id = id WHERE room_id = ? ORDER BY seat",
    )
      .bind(roomId)
      .all();
    expect(results).toEqual([
      { seat: 0, kind: "human", account_id: hostId, cpu_level: null },
      ...[1, 2, 3].map((seat) => ({ seat, kind: "cpu", account_id: null, cpu_level: "1" })),
    ]);
  },
);
