import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import type { GameRoomRpc, RoomResult } from "@tetraboard/realtime-api";
import { assert, expect, test, vi } from "vitest";

function unwrap<T>(result: RoomResult<T>): T {
  assert(result.ok, JSON.stringify(result));
  return result.value;
}

async function create(roomId: string) {
  const room: DurableObjectStub & GameRoomRpc = exports.GameRoom.getByName(roomId);
  unwrap(await room.create({ roomId, gameId: "reversi", hostId: "host", name: "公開ルーム" }));
  return room;
}

function indexed(roomId: string) {
  return env.DB.prepare("SELECT * FROM open_rooms WHERE room_id = ?").bind(roomId).first();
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
  const room = await create(id);
  await runDurableObjectAlarm(room);
  expect(await indexed(id)).toMatchObject({
    game_id: "reversi",
    name: "公開ルーム",
    host_id: "host",
    listed: 0,
    status: "waiting",
    open_seats: 2,
    seats: "[null,null]",
  });

  unwrap(await room.join({ playerId: "host" }));
  unwrap(await room.addCpu({ playerId: "host", level: 1 }));
  await runDurableObjectAlarm(room);
  expect(await indexed(id)).toMatchObject({
    listed: 0,
    status: "waiting",
    open_seats: 0,
    seats: JSON.stringify([{ kind: "human", playerId: "host" }, { kind: "cpu" }]),
  });

  unwrap(await room.removeCpu({ playerId: "host", seat: 1 }));
  await runDurableObjectAlarm(room);
  expect(await indexed(id)).toMatchObject({ open_seats: 1 });

  unwrap(await room.join({ playerId: "guest" }));
  const started = unwrap(await room.start({ playerId: "host" }));
  await runDurableObjectAlarm(room);
  const playing = await indexed(id);
  expect(playing).toMatchObject({ listed: 1, status: "playing", open_seats: 0 });

  const turn = started.seats[started.pendingSeats[0]!];
  assert(turn?.kind === "human");
  unwrap(await room.resign({ playerId: turn.playerId }));
  await runDurableObjectAlarm(room);
  expect(await indexed(id)).toBeNull();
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

test("D1 の失敗を Alarm で再試行し、索引を削除できてから片付ける", async () => {
  const id = "index-retry-cleanup";
  const room = await create(id);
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
  } finally {
    await env.DB.exec("ALTER TABLE unavailable_rooms RENAME TO open_rooms");
  }
  await runInDurableObject(room, (_, { storage }) => {
    storage.sql.exec("UPDATE room SET index_retry_at = 0");
  });
  await runDurableObjectAlarm(room);
  expect(await indexed(id)).toBeNull();
  expect(await room.snapshot({ playerId: null })).toEqual({
    ok: false,
    error: { code: "room_not_found" },
  });
});
