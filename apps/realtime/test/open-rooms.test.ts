import { ticketProtocolHeaders } from "./socket-headers.ts";
import { evictDurableObject, runInDurableObject } from "cloudflare:test";
import { runAlarmLikeProduction, startReadyMatch } from "./alarm.ts";
import { reversi } from "@tetraboard/reversi";
import { humans, pendingPlayer } from "./rated-room-fixture.ts";
import { env, exports } from "cloudflare:workers";
import { activeHumanSeatSql, type GameRoomRpc, type RoomResult } from "@tetraboard/realtime-api";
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

/** 画面の Worker が一覧の判定に使う条件を、ルームが書いた行に当てる（ADR 0042 決定 2）。 */
async function hasActiveHuman(roomId: string) {
  const row = await env.DB.prepare(
    `SELECT ${activeHumanSeatSql("seats")} AS active FROM open_rooms WHERE room_id = ?`,
  )
    .bind(roomId)
    .first<{ active: number }>();
  return row?.active;
}

async function indexedSeats(roomId: string) {
  const { results } = await env.DB.prepare(
    "SELECT account_id FROM open_room_seats WHERE room_id = ? ORDER BY account_id",
  )
    .bind(roomId)
    .all<{ account_id: string }>();
  return results.map(({ account_id }) => account_id);
}

async function connect(room: DurableObjectStub & GameRoomRpc, playerId: string | null) {
  const { ticket } = unwrap(await room.issueTicket({ playerId }));
  const { webSocket } = await room.fetch("https://example.com/", {
    headers: { Upgrade: "websocket", ...ticketProtocolHeaders(ticket) },
  });
  assert(webSocket);
  webSocket.accept();
  return webSocket;
}

test.each([0, 1])(
  "待機中の退室で最初に着席した人間がホストになり、索引も変わる (%i)",
  async (delay) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const now = Date.now() + 60_000;
    vi.setSystemTime(now);
    try {
      const id = `index-host-transfer-${delay}`;
      const room = await create(id, "four-reversi");
      unwrap(await room.join({ playerId: "host", seat: 0 }));
      unwrap(await room.addCpu({ playerId: "host", seat: 1, level: 1 }));
      vi.setSystemTime(now + 1);
      unwrap(await room.join({ playerId: "first", seat: 3 }));
      vi.setSystemTime(now + 1 + delay);
      unwrap(await room.join({ playerId: "second", seat: 2 }));
      await evictDurableObject(room);
      const nextHost = delay === 0 ? "second" : "first";
      const socket = await connect(room, nextHost);
      try {
        const left = unwrap(await room.leave({ playerId: "host" }));
        expect(left).toMatchObject({ status: "waiting", hostId: nextHost, yourSeat: null });
        expect(left.seats[0]).toBeNull();
        await runAlarmLikeProduction(room);
        expect(await indexed(id)).toMatchObject({
          host_id: nextHost,
          open_seats: 1,
          listed: 1,
          rated: 0,
        });
        expect(await indexedSeats(id)).toEqual(["first", "second"]);

        socket.close(1000);
        await vi.waitFor(async () => {
          await runAlarmLikeProduction(room);
          expect(await indexed(id)).toMatchObject({ listed: 0 });
        });
        expect(unwrap(await room.snapshot({ playerId: nextHost })).yourSeat).not.toBeNull();
      } finally {
        socket.close(1000);
      }
    } finally {
      vi.useRealTimers();
    }
  },
);

test("最後の人間が退室すると観戦者が接続中でもルームと索引を消す", async () => {
  const id = "index-last-human-leaves";
  const room = await create(id, "four-reversi");
  unwrap(await room.addCpu({ playerId: "host", level: 1 }));
  unwrap(await room.join({ playerId: "host" }));
  const watcher = await connect(room, "watcher");
  const closed = new Promise<CloseEvent>((resolve) => watcher.addEventListener("close", resolve));
  await runAlarmLikeProduction(room);
  expect(await indexedSeats(id)).toEqual(["host"]);

  const before = unwrap(await room.snapshot({ playerId: "watcher" }));
  expect(unwrap(await room.leave({ playerId: "watcher" }))).toEqual(before);
  await runAlarmLikeProduction(room);
  expect(unwrap(await room.snapshot({ playerId: "watcher" }))).toEqual(before);

  expect(unwrap(await room.leave({ playerId: "host" })).hostId).toBe("host");
  await runAlarmLikeProduction(room);
  expect(await room.snapshot({ playerId: null })).toEqual({
    ok: false,
    error: { code: "room_not_found" },
  });
  expect(await closed).toMatchObject({ code: 1000, reason: "room_closed" });
  expect(await indexed(id)).toBeNull();
  expect(await indexedSeats(id)).toEqual([]);
});

test("対局中の退室で終局し、退室した席と棋譜を残す", async () => {
  const id = "playing-leave";
  const room = await create(id);
  unwrap(await room.join({ playerId: "host" }));
  unwrap(await room.join({ playerId: "guest" }));
  const before = await startReadyMatch(room, "host");
  const guest = await connect(room, "guest");
  try {
    const left = unwrap(await room.leave({ playerId: "host" }));
    expect(left).toMatchObject({
      status: "finished",
      hostId: "guest",
      yourSeat: null,
      leftSeats: [0],
      seats: before.seats,
      outcome: { detail: { reason: "last_player" } },
    });
    expect(unwrap(await room.leave({ playerId: "host" }))).toEqual(left);
    const record = unwrap(await room.record());
    expect(
      record.events.filter((event) => (event as { type: string }).type === "forfeited"),
    ).toMatchObject([{ seat: 0, reason: "left" }]);
    await runAlarmLikeProduction(room);
    expect(unwrap(await room.snapshot({ playerId: "host" }))).toMatchObject({
      status: "waiting",
      seats: [null, before.seats[1]],
      hostId: "guest",
    });
    expect(await indexed(id)).toMatchObject({ status: "waiting", listed: 1, open_seats: 1 });

    const leftGuest = unwrap(await room.leave({ playerId: "guest" }));
    expect(leftGuest).toMatchObject({ status: "waiting", seats: [null, null], hostId: "guest" });
    await runAlarmLikeProduction(room);
    expect(await room.snapshot({ playerId: null })).toEqual({
      ok: false,
      error: { code: "room_not_found" },
    });
  } finally {
    guest.close(1000);
  }
});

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
  await runAlarmLikeProduction(room);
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
  await runAlarmLikeProduction(room);
  expect(await indexed(id)).toMatchObject({
    listed: 0,
    status: "waiting",
    open_seats: 2,
    seats: JSON.stringify([{ kind: "human", playerId: "host" }, { kind: "cpu" }, null, null]),
  });
  expect(await indexedSeats(id)).toEqual(["host"]);

  unwrap(await room.removeCpu({ playerId: "host", seat: 1 }));
  await runAlarmLikeProduction(room);
  expect(await indexed(id)).toMatchObject({ open_seats: 3 });

  for (const playerId of ["guest1", "guest2", "guest3"]) unwrap(await room.join({ playerId }));
  const started = await startReadyMatch(room, "host");
  await runAlarmLikeProduction(room);
  const playing = await indexed(id);
  expect(playing).toMatchObject({ listed: 1, status: "playing", open_seats: 0 });
  expect(await indexedSeats(id)).toEqual(["guest1", "guest2", "guest3", "host"]);

  const turn = started.seats[started.pendingSeats[0]!];
  assert(turn?.kind === "human");
  unwrap(await room.resign({ playerId: turn.playerId }));
  await runAlarmLikeProduction(room);
  expect(await indexed(id)).toBeNull();
  expect(await indexedSeats(id)).toEqual([]);
});

test("待機中の公開は着席済みの人間の接続だけで変わる", async () => {
  const id = "index-presence";
  const room = await create(id);

  const watcher = await connect(room, null);
  const host = await connect(room, "host");
  try {
    await runAlarmLikeProduction(room);
    expect(await indexed(id)).toMatchObject({ listed: 0 });

    unwrap(await room.join({ playerId: "host" }));
    await runAlarmLikeProduction(room);
    expect(await indexed(id)).toMatchObject({ listed: 1 });

    host.close(1000);
    await vi.waitFor(async () => {
      await runAlarmLikeProduction(room);
      expect(await indexed(id)).toMatchObject({ listed: 0 });
    });
    const reconnected = await connect(room, "host");
    try {
      await runAlarmLikeProduction(room);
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
    const { webSocket } = await room.fetch("https://example.com/", {
      headers: { Upgrade: "websocket", ...ticketProtocolHeaders(ticket) },
    });
    assert(webSocket);
    webSocket.accept();
    try {
      const alarmAt = () => runInDurableObject(room, (_, { storage }) => storage.getAlarm());
      await runAlarmLikeProduction(room);
      expect(await indexed(id)).toMatchObject({ listed: 1, updated_at: now });
      expect(await alarmAt()).toBe(now + 45_000);

      vi.setSystemTime(now + interval);
      await runInDurableObject(room, (_, ctx) => {
        // 時刻を進める間も接続が生きていた状態を作る。
        const [socket] = ctx.getWebSockets();
        assert(socket);
        socket.serializeAttachment({ playerId: "host", acceptedAt: Date.now() });
      });
      await runAlarmLikeProduction(room);
      expect(await indexed(id)).toMatchObject({ listed: 1, updated_at: now });
      expect(await alarmAt()).toBe(now + interval + 45_000);

      await runInDurableObject(room, (_, ctx) => {
        // close を発火させず、数え直すと着席者の接続が見つからない状態を作る。
        const [socket] = ctx.getWebSockets();
        assert(socket);
        socket.serializeAttachment({ playerId: null });
      });
      expect(await indexed(id)).toMatchObject({ listed: 1 });
      vi.setSystemTime(now + interval * 2);
      await runAlarmLikeProduction(room);
      expect(await indexed(id)).toMatchObject({ listed: 0, updated_at: now + interval * 2 });
      expect(await alarmAt()).toBe(now + interval * 2 + 180_000);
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
    await runAlarmLikeProduction(room);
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
  await runAlarmLikeProduction(room);
  expect(await indexed(id)).toMatchObject({ name: "公開ルーム" });
  expect(await indexedSeats(id)).toEqual(["host"]);

  await runInDurableObject(room, (_, { storage }) => {
    storage.sql.exec("UPDATE room SET updated_at = 0");
  });
  await env.DB.exec("ALTER TABLE open_rooms RENAME TO unavailable_rooms");
  try {
    await runAlarmLikeProduction(room);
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
  await runAlarmLikeProduction(room);
  expect(await indexed(id)).toBeNull();
  expect(await indexedSeats(id)).toEqual([]);
  expect(await room.snapshot({ playerId: null })).toEqual({
    ok: false,
    error: { code: "room_not_found" },
  });
});

test("対局中に退室した人は観戦者として見え、索引の本人のルームから外れる", async () => {
  const id = "playing-leave-index";
  const room: DurableObjectStub & GameRoomRpc = exports.GameRoom.getByName(id);
  unwrap(
    await room.create({
      roomId: id,
      gameId: "four-reversi",
      hostId: "host",
      name: "公開ルーム",
      settings: { mode: "singles", timeControl: { mainMs: 300000, byoyomiMs: 30000 } },
    }),
  );
  unwrap(await room.join({ playerId: "host" }));
  unwrap(await room.join({ playerId: "guest" }));
  unwrap(await room.addCpu({ playerId: "host", level: 1 }));
  unwrap(await room.addCpu({ playerId: "host", level: 1 }));
  await startReadyMatch(room, "host");

  const left = unwrap(await room.leave({ playerId: "guest" }));
  expect(left).toMatchObject({ status: "playing", yourSeat: null, leftSeats: [1] });
  expect(left.seats[1]).toEqual({ kind: "human", playerId: "guest" });
  expect(await room.act({ playerId: "guest", action: null })).toEqual({
    ok: false,
    error: { code: "not_seated" },
  });
  await runAlarmLikeProduction(room);
  expect(await indexedSeats(id)).toEqual(["host"]);
  expect(JSON.parse(((await indexed(id)) as { seats: string }).seats)).toEqual([
    { kind: "human", playerId: "host" },
    { kind: "human", playerId: "guest", left: true },
    { kind: "cpu" },
    { kind: "cpu" },
  ]);
  expect(await hasActiveHuman(id)).toBe(1);

  unwrap(await room.leave({ playerId: "host" }));
  await runAlarmLikeProduction(room);
  expect(await hasActiveHuman(id)).toBe(0);
});

test("移す先のないまま退室したホストはホストの操作ができず、次に座った人間がホストになる", async () => {
  const id = "host-after-empty";
  const room = await create(id);
  unwrap(await room.join({ playerId: "host" }));
  expect(unwrap(await room.leave({ playerId: "host" })).hostId).toBe("host");
  expect(await room.addCpu({ playerId: "host", level: 1 })).toEqual({
    ok: false,
    error: { code: "not_host" },
  });
  expect(await room.removePlayer({ playerId: "host", seat: 0 })).toEqual({
    ok: false,
    error: { code: "not_host" },
  });
  expect(unwrap(await room.join({ playerId: "guest" })).hostId).toBe("guest");
  await evictDurableObject(room);
  expect(unwrap(await room.snapshot({ playerId: null })).hostId).toBe("guest");
});

test("レート戦は開始後だけホストなしで索引に載り、保存後は消える", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const roomId = "index-rated";
  const room: DurableObjectStub & GameRoomRpc = exports.GameRoom.getByName(roomId);
  const sockets: WebSocket[] = [];
  try {
    unwrap(
      await room.createRated({
        roomId,
        gameId: reversi.id,
        settings: reversi.defaultSettings,
        seats: humans(2),
      }),
    );
    sockets.push(await connect(room, "p0"), await connect(room, "p1"));
    const { startsAt } = unwrap(await room.snapshot({ playerId: null }));
    assert(startsAt !== null);
    await runAlarmLikeProduction(room);
    expect(await indexed(roomId)).toBeNull();
    expect(await indexedSeats(roomId)).toEqual([]);

    vi.setSystemTime(startsAt);
    await runAlarmLikeProduction(room);
    expect(await indexed(roomId)).toMatchObject({ rated: 1, status: "playing", host_id: "" });
    expect(await indexedSeats(roomId)).toEqual(["p0", "p1"]);

    const playerId = pendingPlayer(unwrap(await room.snapshot({ playerId: null })));
    unwrap(await room.resign({ playerId }));
    await runAlarmLikeProduction(room);
    expect(
      await env.DB.prepare("SELECT rated FROM matches WHERE room_id = ?").bind(roomId).first(),
    ).toEqual({ rated: 1 });
    expect(await indexed(roomId)).toBeNull();
    expect(await indexedSeats(roomId)).toEqual([]);
  } finally {
    for (const socket of sockets) socket.close(1000);
    vi.useRealTimers();
  }
});
