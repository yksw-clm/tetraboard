import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import type { GameRoomRpc, RoomResult } from "@tetraboard/realtime-api";
import { assert, expect, test, vi } from "vitest";

function unwrap<T>(result: RoomResult<T>): T {
  assert(result.ok, JSON.stringify(result));
  return result.value;
}

async function create(roomId: string, gameId = "reversi") {
  const room: DurableObjectStub & GameRoomRpc = exports.GameRoom.getByName(roomId);
  unwrap(
    await room.create({
      roomId,
      gameId,
      hostId: "host",
      name: "公開ルーム",
      ...(gameId === "four-reversi"
        ? { settings: { mode: "doubles", timeControl: { mainMs: 300000, byoyomiMs: 30000 } } }
        : {}),
    }),
  );
  return room;
}

function indexed(roomId: string) {
  return env.DB.prepare("SELECT * FROM open_rooms WHERE room_id = ?").bind(roomId).first();
}

async function indexedSeats(roomId: string) {
  const { results } = await env.DB.prepare(
    "SELECT account_id FROM open_room_seats WHERE room_id = ? ORDER BY account_id",
  )
    .bind(roomId)
    .all<{ account_id: string }>();
  return results.map(({ account_id }) => account_id);
}

test("ルーム名の形が合わないと create を断る", async () => {
  const roomId = "invalid-room-name";
  const room: DurableObjectStub & GameRoomRpc = exports.GameRoom.getByName(roomId);
  expect(await room.create({ roomId, gameId: "reversi", hostId: "host", name: "" })).toEqual({
    ok: false,
    error: { code: "invalid_room_name" },
  });
  expect(await indexed(roomId)).toBeNull();
});

test("作成、着席、CPU の出入り、開始、終局を索引に反映する", async () => {
  const id = "index-lifecycle";
  const room = await create(id, "four-reversi");
  await runDurableObjectAlarm(room);
  expect(await indexed(id)).toMatchObject({
    game_id: "four-reversi",
    name: "公開ルーム",
    host_id: "host",
    listed: 0,
    status: "waiting",
    open_seats: 4,
    seats: "[null,null,null,null]",
  });
  expect(await indexedSeats(id)).toEqual([]);

  unwrap(await room.join({ playerId: "host" }));
  unwrap(await room.addCpu({ playerId: "host", level: 1 }));
  await runDurableObjectAlarm(room);
  expect(await indexed(id)).toMatchObject({
    listed: 0,
    status: "waiting",
    open_seats: 2,
    seats: JSON.stringify([{ kind: "human", playerId: "host" }, { kind: "cpu" }, null, null]),
  });
  expect(await indexedSeats(id)).toEqual(["host"]);

  unwrap(await room.removeCpu({ playerId: "host", seat: 1 }));
  await runDurableObjectAlarm(room);
  expect(await indexed(id)).toMatchObject({ open_seats: 3 });

  for (const playerId of ["guest1", "guest2", "guest3"]) unwrap(await room.join({ playerId }));
  const started = unwrap(await room.start({ playerId: "host" }));
  await runDurableObjectAlarm(room);
  const playing = await indexed(id);
  expect(playing).toMatchObject({ listed: 1, status: "playing", open_seats: 0 });
  expect(await indexedSeats(id)).toEqual(["guest1", "guest2", "guest3", "host"]);

  const turn = started.seats[started.pendingSeats[0]!];
  assert(turn?.kind === "human");
  unwrap(await room.resign({ playerId: turn.playerId }));
  await runDurableObjectAlarm(room);
  expect(await indexed(id)).toBeNull();
  expect(await indexedSeats(id)).toEqual([]);
});

test("待機中の公開は着席済みの人間の接続だけで変わる", async () => {
  const id = "index-presence";
  const room = await create(id);

  async function connect(playerId: string | null) {
    const { ticket } = unwrap(await room.issueTicket({ playerId }));
    const { webSocket } = await room.fetch(`https://example.com/?ticket=${ticket}`, {
      headers: { Upgrade: "websocket" },
    });
    assert(webSocket);
    webSocket.accept();
    return webSocket;
  }

  const watcher = await connect(null);
  const host = await connect("host");
  try {
    await runDurableObjectAlarm(room);
    expect(await indexed(id)).toMatchObject({ listed: 0 });

    unwrap(await room.join({ playerId: "host" }));
    await runDurableObjectAlarm(room);
    expect(await indexed(id)).toMatchObject({ listed: 1 });

    host.close(1000);
    await vi.waitFor(async () => {
      await runDurableObjectAlarm(room);
      expect(await indexed(id)).toMatchObject({ listed: 0 });
    });
    const reconnected = await connect("host");
    try {
      await runDurableObjectAlarm(room);
      expect(await indexed(id)).toMatchObject({ listed: 1 });
    } finally {
      reconnected.close(1000);
    }
  } finally {
    watcher.close(1000);
  }
});

test("5分ごとの Alarm は通知がなくても着席者の接続を数え直す", async () => {
  const id = "index-presence-recheck";
  const now = Date.now() + 60_000;
  const interval = 5 * 60_000;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
  try {
    const room = await create(id);
    unwrap(await room.join({ playerId: "host" }));
    const { ticket } = unwrap(await room.issueTicket({ playerId: "host" }));
    const { webSocket } = await room.fetch(`https://example.com/?ticket=${ticket}`, {
      headers: { Upgrade: "websocket" },
    });
    assert(webSocket);
    webSocket.accept();
    try {
      const alarmAt = () => runInDurableObject(room, (_, { storage }) => storage.getAlarm());
      await runDurableObjectAlarm(room);
      expect(await indexed(id)).toMatchObject({ listed: 1, updated_at: now });
      expect(await alarmAt()).toBe(now + interval);

      vi.setSystemTime(now + interval);
      await runDurableObjectAlarm(room);
      expect(await indexed(id)).toMatchObject({ listed: 1, updated_at: now });
      expect(await alarmAt()).toBe(now + interval * 2);

      await runInDurableObject(room, (_, ctx) => {
        // close を発火させず、数え直すと着席者の接続が見つからない状態を作る。
        const [socket] = ctx.getWebSockets();
        assert(socket);
        socket.serializeAttachment({ playerId: null });
      });
      expect(await indexed(id)).toMatchObject({ listed: 1 });
      vi.setSystemTime(now + interval * 2);
      await runDurableObjectAlarm(room);
      expect(await indexed(id)).toMatchObject({ listed: 0, updated_at: now + interval * 2 });
      expect(await alarmAt()).toBe(now + 24 * 60 * 60_000);
    } finally {
      webSocket.close(1000);
    }
  } finally {
    vi.useRealTimers();
  }
});

test("D1 の失敗を Alarm で再試行し、索引を削除できてから片付ける", async () => {
  const id = "index-retry-cleanup";
  const room = await create(id);
  unwrap(await room.join({ playerId: "host" }));
  await env.DB.exec("ALTER TABLE open_rooms RENAME TO unavailable_rooms");
  try {
    const before = Date.now();
    await runDurableObjectAlarm(room);
    const retryAt = await runInDurableObject(room, async (_, { storage }) => {
      const pending = storage.sql
        .exec<{ index_attempts: number; index_retry_at: number }>(
          "SELECT index_attempts, index_retry_at FROM room",
        )
        .one();
      expect(pending.index_attempts).toBe(1);
      expect(await storage.getAlarm()).toBe(pending.index_retry_at);
      return pending.index_retry_at;
    });
    expect(retryAt).toBeGreaterThanOrEqual(before + 10_000);
  } finally {
    await env.DB.exec("ALTER TABLE unavailable_rooms RENAME TO open_rooms");
  }

  await runInDurableObject(room, (_, { storage }) => {
    storage.sql.exec("UPDATE room SET index_retry_at = 0");
  });
  await runDurableObjectAlarm(room);
  expect(await indexed(id)).toMatchObject({ name: "公開ルーム" });
  expect(await indexedSeats(id)).toEqual(["host"]);

  await runInDurableObject(room, (_, { storage }) => {
    storage.sql.exec("UPDATE room SET updated_at = 0");
  });
  await env.DB.exec("ALTER TABLE open_rooms RENAME TO unavailable_rooms");
  try {
    await runDurableObjectAlarm(room);
    expect(unwrap(await room.snapshot({ playerId: null })).name).toBe("公開ルーム");
    expect(
      await env.DB.prepare("SELECT name FROM unavailable_rooms WHERE room_id = ?").bind(id).first(),
    ).toEqual({ name: "公開ルーム" });
    expect(await indexedSeats(id)).toEqual(["host"]);
  } finally {
    await env.DB.exec("ALTER TABLE unavailable_rooms RENAME TO open_rooms");
  }
  await runInDurableObject(room, (_, { storage }) => {
    storage.sql.exec("UPDATE room SET index_retry_at = 0");
  });
  await runDurableObjectAlarm(room);
  expect(await indexed(id)).toBeNull();
  expect(await indexedSeats(id)).toEqual([]);
  expect(await room.snapshot({ playerId: null })).toEqual({
    ok: false,
    error: { code: "room_not_found" },
  });
});
