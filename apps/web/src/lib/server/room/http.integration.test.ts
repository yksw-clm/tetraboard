import { env } from "cloudflare:workers";
import {
  TICKET_PROTOCOL,
  TICKET_PROTOCOL_PREFIX,
  type ServerMessage,
} from "@tetraboard/realtime-api";
import { assert, expect, onTestFinished, test, vi } from "vitest";
import type { CreateRoomResponse, JoinRoomResponse, TicketResponse } from "../../room-api";
import { lobbyGames } from "#lib/lobby/catalog.ts";
import { guestResponse } from "../account/guest";
import { resolveSession, type Session } from "../account/session";
import { createRoomResponse, joinRoomResponse, ticketResponse } from "./http";
import { newRoomId } from "./room-id";

const realtime = (env as typeof env & { REALTIME: Fetcher }).REALTIME;
const now = 1_800_000_000_000;

function post(path: string, ip: string, body?: object): Request {
  return new Request(`https://example.com/api/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "CF-Connecting-IP": ip },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function guest(ip: string): Promise<Session> {
  const response = await guestResponse(post("session/guest", ip), null, {
    db: env.DB,
    limiter: env.GUEST_RATE_LIMITER,
    now,
  });
  expect(response.status).toBe(201);
  const [setCookie] = response.headers.getSetCookie();
  assert(setCookie);
  const [cookie] = setCookie.split(";");
  const { session } = await resolveSession(
    env.DB,
    new Request("https://example.com/api/session", { headers: { Cookie: cookie! } }),
    now,
  );
  assert(session);
  return session;
}

async function openSocket(roomId: string, session: Session | null, ip: string) {
  const response = await ticketResponse(post(`rooms/${roomId}/tickets`, ip), roomId, session, {
    rooms: env.GAME_ROOM,
    accessLimiter: env.ROOM_ACCESS_RATE_LIMITER,
  });
  expect(response.status).toBe(201);
  const { ticket } = await response.json<TicketResponse>();
  const upgrade = await realtime.fetch(`https://example.com/ws/rooms/${roomId}`, {
    headers: {
      Upgrade: "websocket",
      "CF-Connecting-IP": ip,
      "Sec-WebSocket-Protocol": `${TICKET_PROTOCOL}, ${TICKET_PROTOCOL_PREFIX}${ticket}`,
    },
  });
  expect(upgrade.status).toBe(101);
  const socket = upgrade.webSocket;
  assert(socket);
  const nextMessage = (onType: "snapshot" | "chat" = "snapshot", status?: "playing") =>
    new Promise<ServerMessage>((resolve) => {
      function receive(event: MessageEvent) {
        const message = JSON.parse(event.data as string) as ServerMessage;
        if (
          message.type === onType &&
          (status === undefined ||
            (message.type === "snapshot" && message.snapshot.status === status))
        ) {
          socket!.removeEventListener("message", receive);
          resolve(message);
        }
      }
      socket.addEventListener("message", receive);
    });
  const initial = nextMessage();
  const history = nextMessage("chat");
  socket.accept();
  await history;
  onTestFinished(() => socket.close());
  return { socket, initial, nextMessage };
}

test("ゲスト 2 人が HTTP で着席し、入室券でつないだ WebSocket から対局し、画面の Worker の D1 で結果を読める", async () => {
  const ip = "192.0.2.20";
  const host = await guest(ip);
  const player = await guest(ip);
  const created = await createRoomResponse(post("rooms", ip, { gameId: "reversi" }), host, {
    rooms: env.GAME_ROOM,
    db: env.DB,
    createLimiter: env.ROOM_CREATE_RATE_LIMITER,
    accountName: async () => "ゲスト",
    newRoomId,
  });
  expect(created.status).toBe(201);
  const { roomId, snapshot } = await created.json<CreateRoomResponse>();
  expect(snapshot.yourSeat).toBe(0);
  const joined = await joinRoomResponse(post(`rooms/${roomId}/join`, ip), roomId, player, {
    rooms: env.GAME_ROOM,
    accessLimiter: env.ROOM_ACCESS_RATE_LIMITER,
  });
  expect(joined.status).toBe(200);
  expect((await joined.json<JoinRoomResponse>()).snapshot.yourSeat).toBe(1);

  const a = await openSocket(roomId, host, ip);
  const b = await openSocket(roomId, player, ip);
  const seats = [host.accountId, player.accountId].map((playerId) => ({ kind: "human", playerId }));
  for (const [index, connection] of [a, b].entries()) {
    expect(await connection.initial).toMatchObject({
      type: "snapshot",
      serverNow: expect.any(Number),
      snapshot: { yourSeat: index, seats, status: "waiting" },
    });
  }

  const started = [a.nextMessage("snapshot", "playing"), b.nextMessage("snapshot", "playing")];
  for (const connection of [a, b]) {
    connection.socket.send(JSON.stringify({ type: "ready", requestId: "ready", ready: true }));
  }
  const messages = await Promise.all(started);
  for (const [index, message] of messages.entries()) {
    expect(message).toMatchObject({
      type: "snapshot",
      serverNow: expect.any(Number),
      snapshot: { yourSeat: index, seats, status: "playing" },
    });
  }
  const initial = messages[0];
  assert(initial?.type === "snapshot");
  const [seat] = initial.snapshot.pendingSeats;
  assert(seat === 0 || seat === 1);
  [a, b][seat]!.socket.send(JSON.stringify({ type: "resign", requestId: "resign" }));
  await expect
    .poll(() =>
      env.DB.prepare("SELECT game_id FROM matches WHERE room_id = ?").bind(roomId).first(),
    )
    .toEqual({ game_id: "reversi" });
  // 開始の秒読み（realtime の COUNTDOWN_MS、3 秒）を本当に待つので、既定の 5 秒では足りないことがある。
  // ルームは auxiliary Worker の Durable Object で、このテストから時計も Alarm も動かせない
  // （realtime 側の test/alarm.ts の形は使えない）。そのため、このテストだけ時間切れを延ばす。
}, 15_000);

test("セッションなしの入室券で観戦できる", async () => {
  const ip = "192.0.2.21";
  const host = await guest(ip);
  const created = await createRoomResponse(post("rooms", ip, { gameId: "reversi" }), host, {
    rooms: env.GAME_ROOM,
    db: env.DB,
    createLimiter: env.ROOM_CREATE_RATE_LIMITER,
    accountName: async () => "ゲスト",
    newRoomId,
  });
  expect(created.status).toBe(201);
  const { roomId } = await created.json<CreateRoomResponse>();
  const viewer = await openSocket(roomId, null, ip);
  expect(await viewer.initial).toMatchObject({
    type: "snapshot",
    serverNow: expect.any(Number),
    snapshot: { yourSeat: null, seats: [{ kind: "human", playerId: host.accountId }, null] },
  });
});

test("ルーム作成時に本人の席と CPU の席・強さを指定できる", async () => {
  const ip = "192.0.2.22";
  const host = await guest(ip);
  const response = await createRoomResponse(
    post("rooms", ip, {
      gameId: "four-reversi",
      seat: 2,
      cpus: [
        { seat: 3, level: 1 },
        { seat: 0, level: 3 },
      ],
    }),
    host,
    {
      rooms: env.GAME_ROOM,
      db: env.DB,
      createLimiter: env.ROOM_CREATE_RATE_LIMITER,
      accountName: async () => "ゲスト",
      newRoomId,
    },
  );
  expect(response.status).toBe(201);
  const { snapshot } = await response.json<CreateRoomResponse>();
  expect(snapshot.yourSeat).toBe(2);
  expect(snapshot.seats).toEqual([
    { kind: "cpu", level: 3 },
    null,
    { kind: "human", playerId: host.accountId },
    { kind: "cpu", level: 1 },
  ]);
});

// CPU 席を受け付けるかは、ロビーの一覧の canAddCpu から導き、realtime の登録と実際の経路で照らす（ADR 0035 の決定 3）。
test.each(
  lobbyGames.map(({ id, canAddCpu }, index) => ({ id, canAddCpu, ip: `192.0.2.${30 + index}` })),
)(
  "$id のルームを CPU 席つきで作ると、canAddCpu が $canAddCpu のとおりに受け付けるか断る",
  async ({ id, canAddCpu, ip }) => {
    const host = await guest(ip);
    const response = await createRoomResponse(
      post("rooms", ip, { gameId: id, cpus: [{ seat: 1, level: 1 }] }),
      host,
      {
        rooms: env.GAME_ROOM,
        db: env.DB,
        createLimiter: env.ROOM_CREATE_RATE_LIMITER,
        accountName: async () => "ゲスト",
        newRoomId,
      },
    );
    const body = await response.json<CreateRoomResponse | { error: { code: string } }>();
    expect({
      status: response.status,
      result: "snapshot" in body ? body.snapshot.seats[1] : body.error,
    }).toEqual(
      canAddCpu
        ? { status: 201, result: { kind: "cpu", level: 1 } }
        : { status: 409, result: { code: "cpu_unavailable" } },
    );
  },
);

test("利用停止中の入室券では観戦者になる", async () => {
  const ip = "192.0.2.94";
  const host = await guest(ip);
  const room = await createRoomResponse(post("rooms", ip, { gameId: "reversi" }), host, {
    rooms: env.GAME_ROOM,
    db: env.DB,
    createLimiter: env.ROOM_CREATE_RATE_LIMITER,
    accountName: async () => "ゲスト",
    newRoomId,
  });
  const { roomId } = await room.json<CreateRoomResponse>();
  const watcher = await openSocket(
    roomId,
    { ...host, suspension: { reason: "spam", endsAt: null } },
    ip,
  );
  expect(await watcher.initial).toMatchObject({ snapshot: { yourSeat: null } });
});

test("対局中は作成と着席が同じ 409 を返し、観戦の券は出る", async () => {
  const ip = "192.0.2.216";
  const player = await guest(ip);
  const playingId = newRoomId();
  const roomId = newRoomId();
  const room = env.GAME_ROOM.getByName(roomId);
  expect(
    (await room.create({ name: "待機中", roomId, gameId: "reversi", hostId: "host" })).ok,
  ).toBe(true);
  await env.DB.prepare("INSERT INTO playing_seats VALUES (?, ?, 'match', ?)")
    .bind(player.accountId, playingId, Date.now())
    .run();
  const newId = vi.fn<() => string>(newRoomId);
  const created = await createRoomResponse(post("rooms", ip, { gameId: "reversi" }), player, {
    db: env.DB,
    rooms: env.GAME_ROOM,
    createLimiter: env.ROOM_CREATE_RATE_LIMITER,
    newRoomId: newId,
    accountName: async () => "ゲスト",
  });
  const access = { rooms: env.GAME_ROOM, accessLimiter: env.ROOM_ACCESS_RATE_LIMITER };
  const joined = await joinRoomResponse(post(`rooms/${roomId}/join`, ip), roomId, player, access);
  expect(newId).not.toHaveBeenCalled();
  for (const response of [created, joined]) {
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: { code: "playing_elsewhere" },
      roomId: playingId,
    });
  }
  const ticket = await ticketResponse(post(`rooms/${roomId}/ticket`, ip), roomId, null, access);
  expect(ticket.status).toBe(201);
});
