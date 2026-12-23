import { evictDurableObject, runInDurableObject } from "cloudflare:test";
import { runAlarmLikeProduction, startReadyMatch } from "./alarm.ts";
import { env, exports } from "cloudflare:workers";
import {
  TICKET_PROTOCOL,
  type ClientMessage,
  type GameRoomRpc,
  type RoomResult,
  type RoomSnapshot,
  type ServerMessage,
} from "@tetraboard/realtime-api";
import { reversi, type ReversiView } from "@tetraboard/reversi";
import { afterEach, assert, beforeEach, expect, onTestFinished, test, vi } from "vitest";
import { START_SWITCH_NAME } from "../src/start-switch.ts";
import { ticketProtocolHeaders } from "./socket-headers.ts";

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

function fetchPath(path: string, headers: HeadersInit = upgrade, subnet = 0) {
  const requestHeaders = new Headers(headers);
  requestHeaders.set(
    "CF-Connecting-IP",
    `2001:db8:${subnet.toString(16)}:${testNumber.toString(16)}::1`,
  );
  return exports.default.fetch(`https://example.com${path}`, { headers: requestHeaders });
}

function fetchSocket(name: string, ticket?: string, subnet = 0) {
  const path = `/ws/rooms/${encodeURIComponent(name)}`;
  const headers = ticket === undefined ? upgrade : { ...upgrade, ...ticketProtocolHeaders(ticket) };
  return fetchPath(path, headers, subnet);
}

async function openSocket(name: string, ticket: string, subnet = 0) {
  const response = await fetchSocket(name, ticket, subnet);
  expect(response.status).toBe(101);
  expect(response.headers.get("Sec-WebSocket-Protocol")).toBe(TICKET_PROTOCOL);
  const ws = response.webSocket;
  assert(ws);
  const messages: (ServerMessage | "pong")[] = [];
  let read = 0;
  ws.addEventListener("message", (event) => {
    messages.push(event.data === "pong" ? "pong" : (JSON.parse(event.data) as ServerMessage));
  });
  const closed = new Promise<CloseEvent>((resolve) => {
    ws.addEventListener("close", resolve, { once: true });
  });
  ws.accept();
  onTestFinished(() => ws.close());

  const nextMessage = async (): Promise<ServerMessage | "pong"> => {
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
    closed,
    send(input: ClientMessage) {
      ws.send(JSON.stringify(input));
    },
    sendRaw(message: string | ArrayBuffer) {
      ws.send(message);
    },
    nextMessage,
    async nextSnapshot(): Promise<RoomSnapshot> {
      const message = await nextMessage();
      assert(message !== "pong" && message.type === "snapshot", JSON.stringify(message));
      expect(Number.isSafeInteger(message.serverNow)).toBe(true);
      expect(message.serverNow).toBeLessThanOrEqual(Date.now());
      expect(message.snapshot).not.toHaveProperty("serverNow");
      if (initial) {
        initial = false;
        const history = await nextMessage();
        assert(history !== "pong" && history.type === "chat" && history.replace);
      }
      return message.snapshot;
    },
  };
}

async function connect(name: string, room: GameRoomRpc, playerId: string | null, subnet = 0) {
  const { ticket } = unwrap(await room.issueTicket({ playerId }));
  return openSocket(name, ticket, subnet);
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

test("WebSocket で準備を断り、停止中に秒読みが終わると取り消しを配る", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const name = "WebSocket start switch";
  const { room, stub } = await createRoom(name);
  unwrap(await room.join({ playerId: hostId }));
  unwrap(await room.join({ playerId: guestId }));
  const host = await connect(name, room, hostId);
  const guest = await connect(name, room, guestId);
  await host.nextSnapshot();
  await guest.nextSnapshot();
  // ゲストがつながったときのスナップショットも読む。
  await host.nextSnapshot();

  unwrap(await room.ready({ playerId: hostId, ready: true }));
  const { startsAt } = unwrap(await room.ready({ playerId: guestId, ready: true }));
  assert(startsAt !== null);
  await host.nextSnapshot();
  expect(await host.nextSnapshot()).toMatchObject({ startsAt });

  const startSwitch = exports.StartSwitch.getByName(START_SWITCH_NAME);
  await startSwitch.pause(startsAt + 60_000);
  onTestFinished(async () => {
    await startSwitch.resume();
  });
  host.send({ type: "ready", ready: true, requestId: "paused-ready" });
  expect(await host.nextMessage()).toEqual(resultMessage("paused-ready", "match_start_paused"));

  vi.setSystemTime(startsAt);
  expect(await runAlarmLikeProduction(stub)).toBe(true);
  expect(await host.nextSnapshot()).toMatchObject({
    status: "waiting",
    readySeats: [],
    startsAt: null,
  });
});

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

  vi.useFakeTimers({ toFake: ["Date"] });
  for (let move = 1; move <= 60 && current[0].status === "playing"; move += 1) {
    vi.setSystemTime(Date.now() + 500);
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
  expect(ticket).toMatch(/^\d{13}[A-Za-z0-9_-]{43}$/);

  expect((await fetchSocket(name)).status).toBe(401);
  expect((await fetchSocket(name, "a".repeat(43))).status).toBe(401);
  expect((await fetchSocket(name, "a".repeat(2048))).status).toBe(401);
  const nonUpgrade = await fetchPath(`/ws/rooms/${name}`, ticketProtocolHeaders(ticket));
  expect(nonUpgrade.status).toBe(426);
  for (const path of ["/other", "/ws/rooms/", "/ws/rooms/ticket/extra"]) {
    expect((await fetchPath(path)).status).toBe(404);
  }
  const socket = await openSocket(name, ticket);
  expect((await socket.nextSnapshot()).status).toBe("waiting");
  const reused = await fetchSocket(name, ticket);
  expect(reused.status).toBe(401);
  expect(reused.webSocket).toBeNull();
  expect(reused.headers.get("Sec-WebSocket-Protocol")).toBeNull();
});

test("クエリだけの入室券は Worker 経由のルームで 401 になる", async () => {
  const name = "query-only-room-ticket";
  const { room } = await createRoom(name);
  const { ticket } = unwrap(await room.issueTicket({ playerId: hostId }));
  const response = await fetchPath(`/ws/rooms/${name}?ticket=${ticket}`);
  expect(response.status).toBe(401);
  expect(response.webSocket).toBeNull();
});

test("期限切れの入室券を断り、発行時に残っている期限切れの券を消す", async () => {
  const name = "expired-ticket";
  const { room, stub } = await createRoom(name);
  vi.useFakeTimers({ toFake: ["Date"] });
  const now = Date.now();
  const expired = [`${now}${"a".repeat(43)}`, `${now - 1}${"b".repeat(43)}`] as const;
  const valid = `${now + 1}${"c".repeat(43)}`;
  const oldFormat = "d".repeat(43);
  await runInDurableObject(stub, (_instance, state) => {
    for (const [token, expiresAt] of [
      [expired[0], now],
      [expired[1], now - 1],
      [valid, now + 1],
      [oldFormat, now + 60_000],
    ] as const) {
      state.storage.kv.put(`ticket:${token}`, { playerId: hostId, expiresAt });
    }
  });

  expect((await fetchSocket(name, expired[0])).status).toBe(401);
  expect((await fetchSocket(name, oldFormat)).status).toBe(401);
  const { ticket } = unwrap(await room.issueTicket({ playerId: hostId }));
  const remaining = await runInDurableObject(stub, (_instance, state) =>
    Array.from(state.storage.kv.list({ prefix: "ticket:" }), ([key]) => key),
  );
  expect(remaining).toEqual([`ticket:${valid}`, `ticket:${ticket}`, `ticket:${oldFormat}`]);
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

test("心拍には応え、接続ごとにメッセージの数と大きさを制限する", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const name = "message-limit";
  const { room } = await createRoom(name);
  const spectator = await connect(name, room, null);
  const other = await connect(name, room, null);
  await spectator.nextSnapshot();
  await other.nextSnapshot();

  for (let i = 0; i < 100; i++) spectator.sendRaw("ping");
  for (let i = 0; i < 100; i++) expect(await spectator.nextMessage()).toBe("pong");

  spectator.sendRaw("あ".repeat(8193));
  spectator.sendRaw(new ArrayBuffer(8193));
  expect(await spectator.nextMessage()).toEqual(resultMessage(null, "message_too_large"));
  expect(await spectator.nextMessage()).toEqual(resultMessage(null, "message_too_large"));
  spectator.sendRaw(" ".repeat(8192));
  expect(await spectator.nextMessage()).toEqual(resultMessage(null, "invalid_message"));

  for (let i = 3; i <= 20; i++) spectator.send({ type: "join", requestId: String(i) });
  for (let i = 3; i < 20; i++) {
    expect(await spectator.nextMessage()).toEqual(resultMessage(String(i), "not_seated"));
  }
  expect(await spectator.nextMessage()).toEqual(resultMessage("20", "rate_limited"));
  other.send({ type: "join", requestId: "other" });
  expect(await other.nextMessage()).toEqual(resultMessage("other", "not_seated"));
});

test("上限で閉じた対局中の接続は猶予の間につなぎ直せる", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const name = "message-limit-reconnect";
  const { room, stub } = await createRoom(name);
  unwrap(await room.join({ playerId: hostId }));
  unwrap(await room.join({ playerId: guestId }));
  const host = await connect(name, room, hostId);
  const guest = await connect(name, room, guestId);
  await host.nextSnapshot();
  await guest.nextSnapshot();
  await host.nextSnapshot();
  await startReadyMatch(room, hostId);
  for (let i = 0; i < 61; i++) host.sendRaw("{}");
  expect(await host.closed).toMatchObject({ code: 1008, reason: "rate_limited" });
  expect(unwrap(await room.snapshot({ playerId: guestId })).disconnectedSeats).toEqual([0]);

  vi.setSystemTime(Date.now() + 10_000);
  const reconnected = await connect(name, room, hostId);
  expect(await reconnected.nextSnapshot()).toMatchObject({
    status: "playing",
    yourSeat: 0,
    disconnectedSeats: [],
  });
  await runAlarmLikeProduction(stub);
  const disconnectedAt = await runInDurableObject(stub, (_, { storage }) =>
    storage.sql.exec("SELECT disconnected_at FROM seats WHERE seat = 0").one(),
  );
  expect(disconnectedAt).toEqual({ disconnected_at: null });
  const current = unwrap(await room.snapshot({ playerId: hostId }));
  expect(current).toMatchObject({ status: "playing", yourSeat: 0, outcome: null });
  reconnected.sendRaw("{}");
  expect(await reconnected.nextMessage()).toEqual(resultMessage(null, "invalid_message"));
});

test("セッション終了は休止後も同じセッションと旧版の接続を閉じ、最後の接続で切断にする", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const name = "end-session";
  const { room, stub } = await createRoom(name);
  unwrap(await room.join({ playerId: hostId }));
  unwrap(await room.join({ playerId: guestId }));
  const open = async (playerId: string, session?: string) => {
    const { ticket } = unwrap(
      await room.issueTicket({ playerId, ...(session === undefined ? {} : { session }) }),
    );
    const socket = await openSocket(name, ticket);
    await socket.nextSnapshot();
    return socket;
  };
  const ended = await open(hostId, "ending");
  const legacy = await open(hostId);
  const otherSession = await open(hostId, "other");
  const guest = await open(guestId, "ending");
  await startReadyMatch(room, hostId);
  await evictDurableObject(stub);

  const close = { code: 4009, reason: "session_ended" };
  await room.endSession({ playerId: hostId, session: "ending" });
  expect(await ended.closed).toMatchObject(close);
  expect(await legacy.closed).toMatchObject(close);
  expect(unwrap(await room.snapshot({ playerId: hostId })).disconnectedSeats).toEqual([]);
  guest.sendRaw("ping");
  let message = await guest.nextMessage();
  while (message !== "pong") message = await guest.nextMessage();

  await room.endSession({ playerId: hostId, reason: "session_changed" });
  expect(await otherSession.closed).toMatchObject({ code: 4010, reason: "session_changed" });
  expect(unwrap(await room.snapshot({ playerId: hostId }))).toMatchObject({
    status: "playing",
    yourSeat: 0,
    disconnectedSeats: [0],
    leftSeats: [],
  });
  const disconnectedAt = Date.now();
  vi.setSystemTime(disconnectedAt + 30_000);
  await open(guestId, "ending");
  vi.setSystemTime(disconnectedAt + 60_000);
  await runAlarmLikeProduction(stub);
  expect(unwrap(await room.snapshot({ playerId: hostId }))).toMatchObject({
    yourSeat: 0,
    leftSeats: [],
  });
  const events = await env.DB.prepare(
    "SELECT events FROM matches JOIN match_events ON match_id = id WHERE room_id = ?",
  )
    .bind(name)
    .first<string>("events");
  assert(events);
  expect(JSON.parse(events).at(-1)).toMatchObject({
    type: "forfeited",
    reason: "disconnected",
    seat: 0,
  });
});

test("終了したセッションのルームの券を消す", async () => {
  const name = "end-session-tickets";
  const { room } = await createRoom(name);
  const ended = unwrap(await room.issueTicket({ playerId: hostId, session: "ending" }));
  const other = unwrap(await room.issueTicket({ playerId: hostId, session: "other" }));
  const legacy = unwrap(await room.issueTicket({ playerId: hostId }));
  const unrelated = unwrap(await room.issueTicket({ playerId: guestId, session: "ending" }));

  await room.endSession({ playerId: hostId, session: "ending" });
  expect((await fetchSocket(name, ended.ticket)).status).toBe(401);
  const otherSocket = await openSocket(name, other.ticket);
  expect((await otherSocket.nextSnapshot()).status).toBe("waiting");
  const unrelatedSocket = await openSocket(name, unrelated.ticket);
  expect((await unrelatedSocket.nextSnapshot()).status).toBe("waiting");
  const remaining = unwrap(await room.issueTicket({ playerId: hostId, session: "other" }));
  await room.endSession({ playerId: hostId });
  expect((await fetchSocket(name, legacy.ticket)).status).toBe(401);
  expect((await fetchSocket(name, remaining.ticket)).status).toBe(401);
});

test("今のセッションを除いて対局中の接続と未使用の券を閉じる", async () => {
  const name = "end-other-sessions";
  const { room } = await createRoom(name);
  unwrap(await room.join({ playerId: hostId }));
  unwrap(await room.join({ playerId: guestId }));
  const issue = async (session?: string) =>
    unwrap(
      await room.issueTicket({ playerId: hostId, ...(session === undefined ? {} : { session }) }),
    ).ticket;
  const current = await openSocket(name, await issue("current"));
  const other = await openSocket(name, await issue("other"));
  const legacy = await openSocket(name, await issue());
  await connect(name, room, guestId);
  await startReadyMatch(room, hostId);
  const keep = await issue("current");
  const remove = await issue("other");
  const removeLegacy = await issue();

  await room.endSession({ playerId: hostId, exceptSession: "current" });
  const close = { code: 4009, reason: "session_ended" };
  expect(await other.closed).toMatchObject(close);
  expect(await legacy.closed).toMatchObject(close);
  expect(unwrap(await room.snapshot({ playerId: hostId }))).toMatchObject({
    status: "playing",
    disconnectedSeats: [],
  });
  current.sendRaw("ping");
  let message = await current.nextMessage();
  while (message !== "pong") message = await current.nextMessage();
  expect((await fetchSocket(name, remove)).status).toBe(401);
  expect((await fetchSocket(name, removeLegacy)).status).toBe(401);
  const kept = await openSocket(name, keep);
  expect((await kept.nextSnapshot()).status).toBe("playing");
});

test("セッション付きの接続は有効なセッションの間だけ着席できる", async () => {
  const name = "session-join";
  const { room } = await createRoom(name);
  const playerId = crypto.randomUUID();
  const session = crypto.randomUUID();
  const { ticket } = unwrap(await room.issueTicket({ playerId, session }));
  const socket = await openSocket(name, ticket);
  await socket.nextSnapshot();
  socket.send({ type: "join", requestId: "missing" });
  expect(await socket.nextMessage()).toEqual(resultMessage("missing", "unauthenticated"));

  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts (id, created_at) VALUES (?, ?)").bind(playerId, now),
    env.DB.prepare(
      "INSERT INTO sessions (token_hash, account_id, created_at, expires_at, id, device) VALUES (?, ?, ?, ?, lower(hex(randomblob(16))), NULL)",
    ).bind(session, playerId, now, now),
  ]);
  socket.send({ type: "join", requestId: "expired" });
  expect(await socket.nextMessage()).toEqual(resultMessage("expired", "unauthenticated"));

  await env.DB.prepare("UPDATE sessions SET expires_at = ? WHERE token_hash = ?")
    .bind(now + 60_000, session)
    .run();
  socket.send({ type: "join", requestId: "valid" });
  expect((await socket.nextSnapshot()).yourSeat).not.toBeNull();
  expect(await socket.nextMessage()).toEqual(resultMessage("valid"));
});

test("上限で閉じた接続の数をルームごとにまとめて記録する", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const name = "message-limit-log";
  const { room } = await createRoom(name);
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  onTestFinished(() => {
    log.mockRestore();
  });
  async function reachCloseLimit() {
    const socket = await connect(name, room, null);
    await socket.nextSnapshot();
    for (let i = 0; i < 61; i++) socket.sendRaw("{}");
    expect(await socket.closed).toMatchObject({ code: 1008, reason: "rate_limited" });
  }
  const record = { event: "ws_message_limited", roomId: name };
  await reachCloseLimit();
  vi.setSystemTime(Date.now() + 59_999);
  await reachCloseLimit();
  expect(log).toHaveBeenCalledExactlyOnceWith({ ...record, count: 1 });
  vi.setSystemTime(Date.now() + 1);
  await reachCloseLimit();
  expect(log.mock.calls).toEqual([[{ ...record, count: 1 }], [{ ...record, count: 2 }]]);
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

test("同じ人の 5 本目の接続で一番古い接続を閉じ、席の人を切断にしない", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const name = "connection limit player";
  const { room, stub } = await createRoom(name);
  unwrap(await room.join({ playerId: hostId }));
  const sockets = [];
  for (let index = 0; index < 4; index++) {
    // 受け付けた順が分かるよう、1 本ごとに時刻を進める。
    vi.setSystemTime(Date.now() + 1);
    const socket = await connect(name, room, hostId);
    await socket.nextSnapshot();
    sockets.push(socket);
  }
  vi.setSystemTime(Date.now() + 1);
  const newest = await connect(name, room, hostId);
  await newest.nextSnapshot();
  const closed = await sockets[0]!.closed;
  expect({ code: closed.code, reason: closed.reason }).toEqual({ code: 4001, reason: "replaced" });

  const state = await runInDurableObject(stub, (_, { storage }) => ({
    seat: storage.sql.exec("SELECT disconnected_at FROM seats WHERE seat = 0").one(),
  }));
  expect(state.seat).toEqual({ disconnected_at: null });
  newest.sendRaw("{}");
  expect(await newest.nextMessage()).toEqual(resultMessage(null, "invalid_message"));
});

test("ログインしていない接続は、接続元のまとまりごとに 20 本までにし、元のアドレスを持たない", async () => {
  const name = "connection limit source";
  const { room, stub } = await createRoom(name);
  for (let index = 0; index < 20; index++) {
    const socket = await connect(name, room, null);
    await socket.nextSnapshot();
  }
  const rejected = await connect(name, room, null);
  const closed = await rejected.closed;
  expect({ code: closed.code, reason: closed.reason }).toEqual({ code: 4002, reason: "room_full" });

  const other = await connect(name, room, null, 1);
  await other.nextSnapshot();

  const sources = await runInDurableObject(stub, (_, state) =>
    state.getWebSockets().map((ws) => (ws.deserializeAttachment() as { source?: string }).source),
  );
  expect(sources).toHaveLength(21);
  expect(new Set(sources).size).toBe(2);
  for (const source of sources) {
    expect(source).toMatch(/^[A-Za-z0-9+/]{12}$/);
  }
});

test("心拍の途絶えた観戦者の接続は数えず、場所が要るときに古い順に閉じる", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const name = "connection limit stale";
  const { room } = await createRoom(name);
  const sockets = [];
  for (let index = 0; index < 20; index++) {
    // 受け付けた順が分かるよう、1 本ごとに時刻を進める。
    vi.setSystemTime(Date.now() + 1);
    const socket = await connect(name, room, null);
    await socket.nextSnapshot();
    sockets.push(socket);
  }
  vi.setSystemTime(Date.now() + 45_000);
  const next = await connect(name, room, null);
  await next.nextSnapshot();
  const closed = await sockets[0]!.closed;
  expect({ code: closed.code, reason: closed.reason }).toEqual({
    code: 4000,
    reason: "heartbeat_timeout",
  });
  // 1 本だけ閉じ、ほかの途絶えた接続は場所が要るまで残す。
  sockets[1]!.sendRaw("{}");
  expect(await sockets[1]!.nextMessage()).toEqual(resultMessage(null, "invalid_message"));
});

test("着席時に利用停止と期限を WebSocket と RPC で確かめる", async () => {
  const name = "suspended-account";
  const id = "suspended-player";
  const { room } = await createRoom(name);
  const socket = await connect(name, room, id);
  expect((await socket.nextSnapshot()).yourSeat).toBeNull();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts (id, created_at) VALUES (?, 0)").bind(id),
    env.DB.prepare("INSERT INTO account_suspensions VALUES (?, 'spam', 0, NULL, 'admin')").bind(id),
  ]);
  onTestFinished(async () => {
    await env.DB.batch([
      env.DB.prepare("DELETE FROM deleted_accounts WHERE account_id = ?").bind(id),
      env.DB.prepare("DELETE FROM accounts WHERE id = ?").bind(id),
    ]);
  });
  socket.send({ type: "join", requestId: "join" });
  expect(await socket.nextMessage()).toEqual(resultMessage("join", "account_suspended"));
  expect(await room.join({ playerId: id })).toEqual({
    ok: false,
    error: { code: "account_suspended" },
  });
  await env.DB.prepare("INSERT INTO deleted_accounts VALUES (?, 0)").bind(id).run();
  expect(await room.join({ playerId: id })).toEqual({
    ok: false,
    error: { code: "account_deleted" },
  });
  await env.DB.batch([
    env.DB.prepare("DELETE FROM deleted_accounts WHERE account_id = ?").bind(id),
    env.DB.prepare("UPDATE account_suspensions SET ends_at = ? WHERE account_id = ?").bind(
      Date.now(),
      id,
    ),
  ]);
  expect(unwrap(await room.join({ playerId: id })).yourSeat).toBe(0);
});
