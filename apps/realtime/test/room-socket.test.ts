import { runInDurableObject } from "cloudflare:test";
import { runAlarmLikeProduction, startReadyMatch } from "./alarm.ts";
import { env, exports } from "cloudflare:workers";
import type {
  ClientMessage,
  GameRoomRpc,
  RoomResult,
  RoomSnapshot,
  ServerMessage,
} from "@tetraboard/realtime-api";
import { reversi, type ReversiView } from "@tetraboard/reversi";
import { afterEach, assert, beforeEach, expect, onTestFinished, test, vi } from "vitest";

const hostId = "host";
const guestId = "guest";
const upgrade = { Upgrade: "websocket" };
let testNumber = 0;

beforeEach(() => {
  testNumber += 1;
});
afterEach(() => vi.useRealTimers());

function unwrap<T>(result: RoomResult<T>): T {
  assert(result.ok, JSON.stringify(result));
  return result.value;
}

async function createRoom(name: string, gameId: string = reversi.id) {
  const stub = exports.GameRoom.getByName(name);
  const room: GameRoomRpc = stub;
  unwrap(await room.create({ name: "ルーム", roomId: name, gameId, hostId }));
  return { room, stub };
}

function fetchPath(path: string, headers: HeadersInit = upgrade) {
  const requestHeaders = new Headers(headers);
  requestHeaders.set("CF-Connecting-IP", `2001:db8:0:${testNumber.toString(16)}::1`);
  return exports.default.fetch(`https://example.com${path}`, { headers: requestHeaders });
}

function fetchSocket(name: string, ticket?: string) {
  const query = ticket === undefined ? "" : `?ticket=${ticket}`;
  return fetchPath(`/ws/rooms/${encodeURIComponent(name)}${query}`);
}

async function openSocket(name: string, ticket: string) {
  const response = await fetchSocket(name, ticket);
  expect(response.status).toBe(101);
  const ws = response.webSocket;
  assert(ws);
  const messages: ServerMessage[] = [];
  let read = 0;
  ws.addEventListener("message", (event) => {
    messages.push(JSON.parse(event.data) as ServerMessage);
  });
  ws.accept();
  onTestFinished(() => ws.close());

  const nextMessage = async (): Promise<ServerMessage> => {
    if (read === messages.length) {
      await new Promise<void>((resolve) => {
        ws.addEventListener("message", () => resolve(), { once: true });
      });
    }
    const message = messages[read++];
    assert(message !== undefined);
    return message;
  };

  let initial = true;
  return {
    send(input: ClientMessage) {
      ws.send(JSON.stringify(input));
    },
    sendRaw(message: string | ArrayBuffer) {
      ws.send(message);
    },
    nextMessage,
    async nextSnapshot(): Promise<RoomSnapshot> {
      const message = await nextMessage();
      assert(message.type === "snapshot", JSON.stringify(message));
      expect(Number.isSafeInteger(message.serverNow)).toBe(true);
      expect(message.serverNow).toBeLessThanOrEqual(Date.now());
      expect(message.snapshot).not.toHaveProperty("serverNow");
      if (initial) {
        initial = false;
        const history = await nextMessage();
        assert(history.type === "chat" && history.replace);
      }
      return message.snapshot;
    },
  };
}

async function connect(name: string, room: GameRoomRpc, playerId: string | null) {
  const { ticket } = unwrap(await room.issueTicket({ playerId }));
  return openSocket(name, ticket);
}

function firstMove(snapshot: RoomSnapshot) {
  const [square] = (snapshot.game as ReversiView).legalMoves;
  assert(square !== undefined);
  return { type: "place", ...square };
}

function resultMessage(requestId: string | null, error?: string) {
  return {
    type: "result",
    requestId,
    result: error === undefined ? { ok: true, value: null } : { ok: false, error: { code: error } },
  };
}

test("WebSocket でホストが CPU を座らせ、外す", async () => {
  const name = "WebSocket CPU";
  const { room } = await createRoom(name, "four-reversi");
  const host = await connect(name, room, hostId);
  const spectator = await connect(name, room, null);
  await host.nextSnapshot();
  await spectator.nextSnapshot();

  spectator.send({ type: "addCpu", requestId: "spectator-add", level: 1 });
  expect(await spectator.nextMessage()).toEqual(resultMessage("spectator-add", "not_host"));
  host.send({ type: "addCpu", requestId: "add", seat: 1, level: 1 });
  expect((await host.nextSnapshot()).seats).toEqual([null, { kind: "cpu", level: 1 }, null, null]);
  expect(await host.nextMessage()).toEqual(resultMessage("add"));
  expect((await spectator.nextSnapshot()).seats).toEqual([
    null,
    { kind: "cpu", level: 1 },
    null,
    null,
  ]);

  host.send({ type: "removeCpu", requestId: "remove", seat: 1 });
  expect((await host.nextSnapshot()).seats).toEqual([null, null, null, null]);
  expect(await host.nextMessage()).toEqual(resultMessage("remove"));
  expect((await spectator.nextSnapshot()).seats).toEqual([null, null, null, null]);
});

test("WebSocket で着席から終局まで進め、毎手の盤を両方の接続に配る", async () => {
  const name = "WebSocket 対局";
  const { room } = await createRoom(name);
  const host = await connect(name, room, hostId);
  const guest = await connect(name, room, guestId);
  const sockets = [host, guest];
  const snapshots = () => Promise.all([host.nextSnapshot(), guest.nextSnapshot()]);

  const initial = await snapshots();
  for (const snapshot of initial) {
    expect(snapshot).toMatchObject({ status: "waiting", seats: [null, null], yourSeat: null });
  }

  host.send({ type: "join", requestId: "host-join", seat: 0 });
  expect((await snapshots()).map((snapshot) => snapshot.seats)).toEqual([
    [{ kind: "human", playerId: hostId }, null],
    [{ kind: "human", playerId: hostId }, null],
  ]);
  expect(await host.nextMessage()).toEqual(resultMessage("host-join"));

  guest.send({ type: "join", requestId: "guest-join" });
  const joined = await snapshots();
  expect(joined.map((snapshot) => snapshot.yourSeat)).toEqual([0, 1]);
  expect(joined.map((snapshot) => snapshot.version)).toEqual(
    initial.map((snapshot) => snapshot.version),
  );
  expect(await guest.nextMessage()).toEqual(resultMessage("guest-join"));

  await startReadyMatch(room, hostId, async () => {
    host.send({ type: "ready", ready: true, requestId: "host-ready" });
    expect((await snapshots())[0].readySeats).toEqual([0]);
    expect(await host.nextMessage()).toEqual(resultMessage("host-ready"));
    guest.send({ type: "ready", ready: true, requestId: "guest-ready" });
    expect((await snapshots())[0].readySeats).toEqual([0, 1]);
    expect(await guest.nextMessage()).toEqual(resultMessage("guest-ready"));
  });
  let current = await snapshots();
  expect(current.map((snapshot) => snapshot.status)).toEqual(["playing", "playing"]);

  for (let move = 1; move <= 60 && current[0].status === "playing"; move += 1) {
    const [seat] = current[0].pendingSeats;
    assert(seat === 0 || seat === 1);
    const socket = sockets[seat];
    assert(socket !== undefined);
    const own = current[seat];
    const requestId = String(move);
    socket.send({ type: "act", requestId, action: firstMove(own), version: own.version });

    const next = await snapshots();
    for (const [index, snapshot] of next.entries()) {
      expect((snapshot.game as ReversiView).moveCount).toBe(move);
      expect(snapshot.version).not.toBe(current[index]?.version);
    }
    expect(await socket.nextMessage()).toEqual(resultMessage(requestId));
    current = next;
  }
  expect(current.map((snapshot) => snapshot.status)).toEqual(["finished", "finished"]);
});

test("RPC の着手を配信し、前の版での WebSocket と RPC の着手を断る", async () => {
  const name = "stale";
  const { room } = await createRoom(name);
  unwrap(await room.join({ playerId: hostId }));
  unwrap(await room.join({ playerId: guestId }));
  const before = await startReadyMatch(room, hostId);
  const [firstSeat] = before.pendingSeats;
  assert(firstSeat === 0 || firstSeat === 1);
  const first = firstSeat === 0 ? hostId : guestId;
  const second = firstSeat === 0 ? guestId : hostId;
  const firstView = unwrap(await room.snapshot({ playerId: first }));
  const socket = await connect(name, room, second);
  const old = await socket.nextSnapshot();

  unwrap(await room.act({ playerId: first, action: firstMove(firstView) }));
  const current = await socket.nextSnapshot();
  expect(current).toEqual(unwrap(await room.snapshot({ playerId: second })));
  expect((current.game as ReversiView).moveCount).toBe(1);
  const action = firstMove(current);
  const count = unwrap(await room.record()).events.length;

  socket.send({ type: "act", requestId: "stale", action, version: old.version });
  expect(await socket.nextMessage()).toEqual(resultMessage("stale", "stale"));
  expect(await room.act({ playerId: second, action, version: old.version })).toEqual({
    ok: false,
    error: { code: "stale" },
  });
  expect(unwrap(await room.record()).events).toHaveLength(count);
});

test("入室券を一度だけ使え、不正な接続を断る", async () => {
  const name = "ticket";
  const missing = exports.GameRoom.getByName("missing-ticket-room");
  expect(await missing.issueTicket({ playerId: hostId })).toEqual({
    ok: false,
    error: { code: "room_not_found" },
  });
  const { room } = await createRoom(name);
  const { ticket } = unwrap(await room.issueTicket({ playerId: hostId }));
  expect(ticket).toMatch(/^[\w-]{43}$/);

  expect((await fetchSocket(name)).status).toBe(401);
  expect((await fetchSocket(name, "a".repeat(43))).status).toBe(401);
  expect((await fetchSocket(name, "a".repeat(2048))).status).toBe(401);
  const nonUpgrade = await fetchPath(`/ws/rooms/${name}?ticket=${ticket}`, {});
  expect(nonUpgrade.status).toBe(426);
  for (const path of ["/other", "/ws/rooms/", "/ws/rooms/ticket/extra"]) {
    expect((await fetchPath(path)).status).toBe(404);
  }
  const socket = await openSocket(name, ticket);
  expect((await socket.nextSnapshot()).status).toBe("waiting");
  const reused = await fetchSocket(name, ticket);
  expect(reused.status).toBe(401);
  expect(reused.webSocket).toBeNull();
});

test("期限切れの入室券を断り、発行時に残っている期限切れの券を消す", async () => {
  const name = "expired-ticket";
  const { room, stub } = await createRoom(name);
  const expired = ["a".repeat(43), "b".repeat(43)] as const;
  await runInDurableObject(stub, (_instance, state) => {
    for (const token of expired) {
      state.storage.kv.put(`ticket:${token}`, { playerId: hostId, expiresAt: Date.now() });
    }
  });

  expect((await fetchSocket(name, expired[0])).status).toBe(401);
  const { ticket } = unwrap(await room.issueTicket({ playerId: hostId }));
  const remaining = await runInDurableObject(stub, (_instance, state) =>
    Array.from(state.storage.kv.list({ prefix: "ticket:" }), ([key]) => key),
  );
  expect(remaining).toEqual([`ticket:${ticket}`]);
});

test("観戦者は状態を受け取れるが操作できない", async () => {
  const name = "spectator";
  const { room } = await createRoom(name);
  const spectator = await connect(name, room, null);
  const snapshot = await spectator.nextSnapshot();
  expect(snapshot.yourSeat).toBeNull();
  const messages: readonly ClientMessage[] = [
    { type: "join", requestId: "join" },
    { type: "ready", requestId: "ready", ready: true },
    { type: "removePlayer", requestId: "removePlayer", seat: 0 },
    { type: "act", requestId: "act", version: snapshot.version, action: {} },
    { type: "resign", requestId: "resign" },
  ];
  for (const message of messages) {
    spectator.send(message);
    expect(await spectator.nextMessage()).toEqual(
      resultMessage(message.requestId, message.type === "removePlayer" ? "not_host" : "not_seated"),
    );
  }
});

test("退会した内部 ID は、退会の前に開いた接続でも、RPC でも席に着けずチャットもできない", async () => {
  const name = "deleted-account";
  const deletedId = "deleted-player";
  const { room } = await createRoom(name);
  const socket = await connect(name, room, deletedId);
  expect((await socket.nextSnapshot()).yourSeat).toBeNull();
  // 接続を開いたあとに退会した（web の退会の batch が deleted_accounts に入れる）。
  await env.DB.prepare("INSERT INTO deleted_accounts (account_id, deleted_at) VALUES (?, 0)")
    .bind(deletedId)
    .run();
  onTestFinished(async () => {
    await env.DB.prepare("DELETE FROM deleted_accounts WHERE account_id = ?").bind(deletedId).run();
  });

  socket.send({ type: "join", requestId: "join" });
  expect(await socket.nextMessage()).toEqual(resultMessage("join", "account_deleted"));
  socket.send({ type: "chat", requestId: "chat", text: "こんにちは" });
  expect(await socket.nextMessage()).toEqual(resultMessage("chat", "not_seated"));
  expect(await room.join({ playerId: deletedId })).toEqual({
    ok: false,
    error: { code: "account_deleted" },
  });
  expect(unwrap(await room.snapshot({ playerId: null })).seats.every((seat) => seat === null)).toBe(
    true,
  );
  // 退会していない人はそのまま着ける。
  expect(unwrap(await room.join({ playerId: guestId })).yourSeat).toBe(0);
});

test("形の合わないメッセージに invalid_message を返す", async () => {
  const name = "invalid-message";
  const { room } = await createRoom(name);
  const socket = await connect(name, room, hostId);
  expect((await socket.nextSnapshot()).status).toBe("waiting");
  const cases = [
    ["{", null],
    [new Uint8Array([1]).buffer, null],
    [JSON.stringify({ type: "unknown", requestId: "unknown" }), "unknown"],
    [JSON.stringify({ type: "join", requestId: "join", seat: "0" }), "join"],
    [JSON.stringify({ type: "ready", requestId: "ready", ready: "true" }), "ready"],
    [
      JSON.stringify({ type: "removePlayer", requestId: "removePlayer", seat: "0" }),
      "removePlayer",
    ],
    [JSON.stringify({ type: "act", requestId: "act", action: {} }), "act"],
    [JSON.stringify({ type: "act", requestId: "no-action", version: "0" }), "no-action"],
  ] as const;
  for (const [message, requestId] of cases) {
    socket.sendRaw(message);
    expect(await socket.nextMessage()).toEqual(resultMessage(requestId, "invalid_message"));
  }
});

test("Alarm で足した時間切れの出来事を、つないでいる全員に配る", async () => {
  // 実時間で Alarm が起きる前に、テストから明示的に起こす。
  const startedAt = Date.now() + 60_000;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(startedAt);
  const name = "alarm-timeout";
  const stub = exports.GameRoom.getByName(name);
  const room: GameRoomRpc = stub;
  const timeControl = { mainMs: 1000, byoyomiMs: 500 };
  unwrap(
    await room.create({
      name: "ルーム",
      roomId: name,
      gameId: reversi.id,
      hostId,
      settings: { timeControl },
    }),
  );
  unwrap(await room.join({ playerId: hostId }));
  unwrap(await room.join({ playerId: guestId }));
  const started = await startReadyMatch(room, hostId);
  const [seat] = started.pendingSeats;
  assert(seat !== undefined);

  const host = await connect(name, room, hostId);
  expect((await host.nextSnapshot()).disconnectedSeats).toHaveLength(1);
  const guest = await connect(name, room, guestId);
  const sockets = [host, guest, await connect(name, room, null)];
  for (const socket of sockets) {
    expect(await socket.nextSnapshot()).toMatchObject({ status: "playing", disconnectedSeats: [] });
  }

  vi.setSystemTime(startedAt + timeControl.mainMs + timeControl.byoyomiMs);
  expect(await runAlarmLikeProduction(stub)).toBe(true);
  for (const socket of sockets) {
    const snapshot = await socket.nextSnapshot();
    expect(snapshot.status).toBe("finished");
    expect(snapshot.outcome?.placements).toContainEqual({ seat, rank: 2 });
  }
  for (const socket of sockets) {
    expect((await socket.nextSnapshot()).status).toBe("waiting");
  }
});
