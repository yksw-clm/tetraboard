import { load } from "../../../routes/rooms/[roomId]/+page.server";

import { env, withEnv } from "cloudflare:workers";
import type { GameRoomRpc, RoomError, RoomSnapshot } from "@tetraboard/realtime-api";
import { expect, test, vi } from "vitest";
import {
  createRoomResponse,
  joinRoomResponse,
  leaveRoomResponse,
  roomShape,
  ticketResponse,
} from "./http";
import { isRoomId, newRoomId } from "./room-id";

const roomId = "0000000001";
const ids = [roomId, "0000000002", "0000000003"];
const session = { accountId: "account", tokenHash: "test-session", suspension: null };

test("入室券に、ログインしている参加者のセッションを渡す", async () => {
  const deps = fakeDeps();
  expect((await ticketResponse(request(), roomId, session, deps)).status).toBe(201);
  expect(deps.stub.issueTicket).toHaveBeenCalledExactlyOnceWith({
    playerId: session.accountId,
    session: session.tokenHash,
  });
});
const snapshot: RoomSnapshot = {
  name: "ルーム",
  gameId: "reversi",
  settings: null,
  hostId: session.accountId,
  rated: null,
  tournament: null,
  seatCount: 2,
  seats: [{ kind: "human", playerId: session.accountId }, null],
  status: "waiting",
  yourSeat: 0,
  leftSeats: [],
  readySeats: [],
  startsAt: null,
  lastMatch: null,
  disconnectedSeats: [],
  pendingSeats: [],
  game: null,
  version: "test",
  outcome: null,
};

function request(body?: string, contentType = "application/json"): Request {
  return new Request("https://example.com/api/rooms", {
    method: "POST",
    headers: { "Content-Type": contentType, "CF-Connecting-IP": "192.0.2.1" },
    body,
  });
}

function createRequest(): Request {
  return request(
    '{"gameId":"reversi","settings":{"clock":null},"seatCount":2,"seat":0,"playerId":"other"}',
  );
}

function fakeDeps(success = true) {
  const stub = {
    isPlaying: vi.fn<GameRoomRpc["isPlaying"]>().mockResolvedValue(false),
    snapshot: vi.fn<GameRoomRpc["snapshot"]>().mockResolvedValue({ ok: true, value: snapshot }),
    create: vi.fn<GameRoomRpc["create"]>().mockResolvedValue({ ok: true, value: snapshot }),
    addCpu: vi.fn<GameRoomRpc["addCpu"]>().mockResolvedValue({ ok: true, value: snapshot }),
    join: vi.fn<GameRoomRpc["join"]>().mockResolvedValue({ ok: true, value: snapshot }),
    leave: vi.fn<GameRoomRpc["leave"]>().mockResolvedValue({ ok: true, value: snapshot }),
    issueTicket: vi
      .fn<GameRoomRpc["issueTicket"]>()
      .mockResolvedValue({ ok: true, value: { ticket: "ticket" } }),
  };
  const getByName = vi.fn<(name: string) => typeof stub>(() => stub);
  const limit = vi.fn<(options: { key: string }) => Promise<{ success: boolean }>>(async () => ({
    success,
  }));
  const shapeLimit = vi.fn<(options: { key: string }) => Promise<{ success: boolean }>>(
    async () => ({ success }),
  );
  const generateId = vi
    .fn<() => string>()
    .mockReturnValueOnce(ids[0]!)
    .mockReturnValueOnce(ids[1]!)
    .mockReturnValueOnce(ids[2]!);
  return {
    rooms: { getByName },
    db: {
      prepare: () => ({ bind: () => ({ all: async () => ({ results: [] }) }) }),
    } as unknown as Pick<D1Database, "prepare">,
    createLimiter: { limit },
    accessLimiter: { limit },
    shapeLimiter: { limit: shapeLimit },
    newRoomId: generateId,
    accountName: vi.fn<() => Promise<string>>().mockResolvedValue("ゲスト"),
    stub,
  };
}

async function expectError(response: Response, status: number, error: { code: string }) {
  expect(response.status).toBe(status);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(await response.json()).toEqual({ error });
}

test("10 バイトの下位 5 ビットからルーム ID を作る", () => {
  const id = newRoomId((bytes) => {
    bytes.set([0, 33, 66, 99, 132, 165, 198, 231, 30, 255]);
    return bytes;
  });
  expect(id).toBe("01234567yz");
  expect(isRoomId(id)).toBe(true);
});

test.each([
  "A000000000",
  "i000000000",
  "l000000000",
  "o000000000",
  "u000000000",
  "000000000",
  "00000000000",
])("形の合わないルーム ID %s を断る", (id) => expect(isRoomId(id)).toBe(false));

test("本人のいない作成と参加は上限も RPC も呼ばずに断る", async () => {
  const deps = fakeDeps();
  await expectError(await createRoomResponse(createRequest(), null, deps), 401, {
    code: "unauthenticated",
  });
  await expectError(await joinRoomResponse(request(), roomId, null, deps), 401, {
    code: "unauthenticated",
  });
  expect(deps.createLimiter.limit).not.toHaveBeenCalled();
  expect(deps.rooms.getByName).not.toHaveBeenCalled();
});

test("本人のいない退室は上限も RPC も呼ばずに断る", async () => {
  const deps = fakeDeps();
  await expectError(await leaveRoomResponse(request(), roomId, null, deps), 401, {
    code: "unauthenticated",
  });
  expect(deps.accessLimiter.limit).not.toHaveBeenCalled();
  expect(deps.stub.leave).not.toHaveBeenCalled();
});

test("セッションの本人が退室し、ルームがなければ 404 を返す", async () => {
  const deps = fakeDeps();
  const left = await leaveRoomResponse(request('{"playerId":"other"}'), roomId, session, deps);
  expect(left.status).toBe(200);
  expect(await left.json()).toEqual({ snapshot });
  expect(deps.accessLimiter.limit).toHaveBeenCalledWith({ key: "room-access:192.0.2.1" });
  expect(deps.rooms.getByName).toHaveBeenCalledWith(roomId);
  expect(deps.stub.leave).toHaveBeenCalledWith({ playerId: session.accountId });

  deps.stub.leave.mockResolvedValueOnce({ ok: false, error: { code: "room_not_found" } });
  await expectError(await leaveRoomResponse(request(), roomId, session, deps), 404, {
    code: "room_not_found",
  });
});

test("形の合わない ID は本文や上限を確かめる前に断る", async () => {
  const deps = fakeDeps();
  const invalid = request("broken");
  await expectError(await joinRoomResponse(invalid, "invalid", null, deps), 404, {
    code: "room_not_found",
  });
  await expectError(await ticketResponse(invalid, "invalid", null, deps), 404, {
    code: "room_not_found",
  });
  expect(invalid.bodyUsed).toBe(false);
  expect(deps.accessLimiter.limit).not.toHaveBeenCalled();
  expect(deps.rooms.getByName).not.toHaveBeenCalled();
});

test("上限を超えたら本文のない 429 を返し RPC を呼ばない", async () => {
  const deps = fakeDeps(false);
  for (const response of [
    await createRoomResponse(createRequest(), session, deps),
    await joinRoomResponse(request(), roomId, session, deps),
    await ticketResponse(request(), roomId, null, deps),
  ]) {
    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("60");
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.body).toBeNull();
  }
  expect(deps.createLimiter.limit.mock.calls).toEqual([
    [{ key: "room-create:192.0.2.1" }],
    [{ key: "room-access:192.0.2.1" }],
    [{ key: "room-access:192.0.2.1" }],
  ]);
  expect(deps.newRoomId).not.toHaveBeenCalled();
  expect(deps.rooms.getByName).not.toHaveBeenCalled();
});

test("ID が 2 回ぶつかったら 3 回目のルームで本人を座らせる", async () => {
  const deps = fakeDeps();
  const collision = { ok: false, error: { code: "room_exists" } } as const;
  deps.stub.create.mockResolvedValueOnce(collision).mockResolvedValueOnce(collision);
  deps.stub.join.mockResolvedValueOnce({ ok: true, value: { ...snapshot, yourSeat: 1 } });
  const response = await createRoomResponse(createRequest(), session, deps);
  expect(response.status).toBe(201);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(await response.json()).toEqual({ roomId: ids[2], snapshot: { ...snapshot, yourSeat: 1 } });
  expect(deps.rooms.getByName.mock.calls).toEqual(ids.map((id) => [id]));
  expect(deps.stub.create.mock.calls).toEqual(
    deps.rooms.getByName.mock.calls.map(([name]) => [
      {
        roomId: name,
        name: "ゲストの部屋",
        gameId: "reversi",
        settings: { clock: null },
        seatCount: 2,
        hostId: session.accountId,
      },
    ]),
  );
  expect(deps.stub.join.mock.calls).toEqual([[{ playerId: session.accountId, seat: 0 }]]);
  expect(deps.createLimiter.limit).toHaveBeenCalledTimes(1);
});

test("ID が 3 回ぶつかったら着席せず 503 を返す", async () => {
  const deps = fakeDeps();
  deps.stub.create.mockResolvedValue({ ok: false, error: { code: "room_exists" } });
  await expectError(await createRoomResponse(createRequest(), session, deps), 503, {
    code: "room_id_unavailable",
  });
  expect(deps.rooms.getByName.mock.calls).toEqual(ids.map((id) => [id]));
  expect(deps.stub.join).not.toHaveBeenCalled();
});

test.each<[RoomError, number]>([
  [{ code: "room_full" }, 409],
  [{ code: "unknown_game" }, 400],
  [{ code: "invalid_settings" }, 400],
  [{ code: "invalid_seat_count" }, 400],
  [{ code: "invalid_seat" }, 400],
  [{ code: "room_not_found" }, 404],
  [{ code: "rejected", reason: { detail: "test" } }, 409],
])("ルームの拒否 %j をそのまま返す", async (error, status) => {
  const deps = fakeDeps();
  deps.stub.create.mockResolvedValueOnce({ ok: false, error });
  deps.stub.join.mockResolvedValue({ ok: false, error });
  deps.stub.issueTicket.mockResolvedValue({ ok: false, error });
  await expectError(await createRoomResponse(createRequest(), session, deps), status, error);
  expect(deps.stub.join).not.toHaveBeenCalled();
  await expectError(await createRoomResponse(createRequest(), session, deps), status, error);
  await expectError(
    await joinRoomResponse(request("", "text/plain"), roomId, session, deps),
    status,
    error,
  );
  await expectError(await ticketResponse(request(), roomId, null, deps), status, error);
});

test("券の API は本文を読まず、本人がいなければ観戦者の券を出す", async () => {
  const deps = fakeDeps();
  const input = request("broken", "text/plain");
  const response = await ticketResponse(input, roomId, null, deps);
  expect(response.status).toBe(201);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(await response.json()).toEqual({ ticket: "ticket" });
  expect(input.bodyUsed).toBe(false);
  expect(deps.stub.issueTicket).toHaveBeenCalledWith({ playerId: null });
});

test.each([
  ["broken", "application/json"],
  ['{"gameId":"reversi"}', "text/plain"],
  [JSON.stringify({ gameId: "reversi", settings: "あ".repeat(3000) }), "application/json"],
  ["{}", "application/json"],
  ["[]", "application/json"],
  ['{"gameId":"reversi","seatCount":"2"}', "application/json"],
  ['{"gameId":"reversi","seat":null}', "application/json"],
])("不正な作成の本文を本人の確認より先に断る %#", async (body, type) => {
  const deps = fakeDeps();
  await expectError(await createRoomResponse(request(body, type), null, deps), 400, {
    code: "invalid_request",
  });
  expect(deps.createLimiter.limit).not.toHaveBeenCalled();
  expect(deps.rooms.getByName).not.toHaveBeenCalled();
});

test("参加は空の本文を許し、数以外の席を断る", async () => {
  const deps = fakeDeps();
  const empty = new Request("https://example.com/api/rooms", { method: "POST" });
  const response = await joinRoomResponse(empty, roomId, session, deps);
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(deps.accessLimiter.limit).toHaveBeenCalledWith({ key: "room-access:unknown" });
  await expectError(await joinRoomResponse(request('{"seat":"1"}'), roomId, null, deps), 400, {
    code: "invalid_request",
  });
  expect(deps.accessLimiter.limit).toHaveBeenCalledTimes(1);
  expect(deps.rooms.getByName).toHaveBeenCalledTimes(1);
});

test("読み込み用の形には観戦者の局面からゲーム ID と席数だけを返す", async () => {
  const deps = fakeDeps();
  expect(await roomShape(request(), roomId, deps)).toMatchObject({
    gameId: "reversi",
    seatCount: 2,
  });
  expect(deps.shapeLimiter.limit).toHaveBeenCalledWith({ key: "room-shape:192.0.2.1" });
  expect(deps.rooms.getByName).toHaveBeenCalledWith(roomId);
  expect(deps.stub.snapshot).toHaveBeenCalledWith({ playerId: null });
  // 入室券の上限は数えない（ADR 0010 の決定 4、ADR 0026 の決定 6）。
  expect(deps.accessLimiter.limit).not.toHaveBeenCalled();
});

test("読み込み用の形はルームがなければ not_found", async () => {
  const deps = fakeDeps();
  deps.stub.snapshot.mockResolvedValueOnce({ ok: false, error: { code: "room_not_found" } });
  expect(await roomShape(request(), roomId, deps)).toBe("not_found");
});

test("回数制限に達したら形を読まず、不正な ID は制限の回数にも入れない", async () => {
  const deps = fakeDeps(false);
  expect(await roomShape(request(), "invalid", deps)).toBe("not_found");
  expect(deps.shapeLimiter.limit).not.toHaveBeenCalled();
  expect(await roomShape(request(), roomId, deps)).toBeNull();
  expect(deps.shapeLimiter.limit).toHaveBeenCalledTimes(1);
  expect(deps.rooms.getByName).not.toHaveBeenCalled();
});

test("形の読み込みに失敗しても null を返す", async () => {
  const deps = fakeDeps();
  deps.shapeLimiter.limit.mockRejectedValueOnce(new Error("limiter"));
  expect(await roomShape(request(), roomId, deps)).toBeNull();
  expect(deps.rooms.getByName).not.toHaveBeenCalled();
  deps.stub.snapshot.mockRejectedValueOnce(new Error("snapshot"));
  expect(await roomShape(request(), roomId, deps)).toBeNull();
});

test.each(
  [
    null,
    {},
    [{ seat: "1", level: 1 }],
    [{ seat: 1.5, level: 1 }],
    [{ seat: 1 }],
    [
      { seat: 1, level: null },
      { seat: 1, level: 1 },
    ],
  ].map((cpus) => ({ cpus })),
)("CPU 席の指定 $cpus が不正ならルームを作らない", async ({ cpus }) => {
  const deps = fakeDeps();
  const body = request(JSON.stringify({ gameId: "reversi", cpus }));
  await expectError(await createRoomResponse(body, session, deps), 400, {
    code: "invalid_request",
  });
  expect(deps.rooms.getByName).not.toHaveBeenCalled();
});

test("作成者を座らせたあと、指定の順に CPU を入れ、最後の状態を返す", async () => {
  const deps = fakeDeps();
  const cpus = [
    { seat: 3, level: 1 },
    { seat: 1, level: 3 },
  ];
  const finalSnapshot = { ...snapshot, version: "after-cpus" };
  deps.stub.addCpu.mockResolvedValueOnce({ ok: true, value: snapshot });
  deps.stub.addCpu.mockResolvedValueOnce({ ok: true, value: finalSnapshot });

  const response = await createRoomResponse(
    request(JSON.stringify({ gameId: "four-shogi", seat: 2, cpus })),
    session,
    deps,
  );

  expect(response.status).toBe(201);
  expect(deps.stub.join).toHaveBeenCalledExactlyOnceWith({ playerId: "account", seat: 2 });
  expect(deps.stub.join).toHaveBeenCalledBefore(deps.stub.addCpu);
  expect(deps.stub.addCpu.mock.calls).toEqual(cpus.map((cpu) => [{ playerId: "account", ...cpu }]));
  expect(await response.json()).toEqual({ roomId, snapshot: finalSnapshot });
});

test.each(["invalid_seat", "invalid_cpu_level"] as const)(
  "CPU を座らせるときの誤り %s を返す",
  async (code) => {
    const deps = fakeDeps();
    deps.stub.addCpu.mockResolvedValueOnce({ ok: false, error: { code } });
    const body = request(
      JSON.stringify({
        gameId: "four-reversi",
        cpus: [
          { seat: 12, level: null },
          { seat: 2, level: 3 },
        ],
      }),
    );
    await expectError(await createRoomResponse(body, session, deps), 400, { code });
    expect(deps.stub.create).toHaveBeenCalledTimes(1);
    expect(deps.stub.addCpu).toHaveBeenCalledTimes(1);
  },
);

test.each([
  ["guest", undefined, "ゲストの部屋"],
  ["member", "　 ", "プレイヤーの部屋"],
  ["guest", "　仲間と対局 ", "仲間と対局"],
] as const)("アカウント %s と入力 %j に合わせてルーム名を渡す", async (state, input, name) => {
  const deps = fakeDeps();
  deps.accountName.mockResolvedValue(state === "member" ? "プレイヤー" : "ゲスト");
  const response = await createRoomResponse(
    request(JSON.stringify({ gameId: "reversi", name: input })),
    session,
    deps,
  );
  expect(response.status).toBe(201);
  expect(deps.stub.create).toHaveBeenCalledWith(expect.objectContaining({ name }));
});

test.each([null, 20, "仲間\nと対局", "example.jp", "対".repeat(21)])(
  "不正なルーム名 %j のときはルームを作らない",
  async (name) => {
    const deps = fakeDeps();
    await expectError(
      await createRoomResponse(request(JSON.stringify({ gameId: "reversi", name })), session, deps),
      400,
      { code: "invalid_room_name" },
    );
    expect(deps.rooms.getByName).not.toHaveBeenCalled();
  },
);

test.each(["invalid", "9999999999"])(
  "存在しないルーム %s を開くとルーム用の 404 になる",
  async (missingId) => {
    const pageRequest = new Request(`https://tetraboard.test/rooms/${missingId}`);
    await expect(
      load({
        params: { roomId: missingId },
        request: pageRequest,
        locals: { session: null },
        setHeaders: () => {},
      } as unknown as Parameters<typeof load>[0]),
    ).rejects.toMatchObject({
      status: 404,
      body: { roomNotFound: true, message: "ルームが見つかりません" },
    });
  },
);

test("ルームは席のプロフィールと見ている本人の組を返す", async () => {
  const viewer = "room-appearance-viewer";
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts VALUES (?, 0)").bind(viewer),
    env.DB.prepare("INSERT INTO appearance_choices VALUES (?, 'shogi', 'clear', 0)").bind(viewer),
  ]);
  const deps = fakeDeps();
  const pageRequest = new Request(`https://tetraboard.test/rooms/${roomId}`);
  await withEnv(
    { ...env, GAME_ROOM: deps.rooms, ROOM_SHAPE_RATE_LIMITER: deps.shapeLimiter },
    async () => {
      const result = await load({
        params: { roomId },
        request: pageRequest,
        locals: { session: { ...session, accountId: viewer } },
        setHeaders: () => {},
      } as unknown as Parameters<typeof load>[0]);
      expect(result).toMatchObject({
        shape: { gameId: snapshot.gameId, seatCount: snapshot.seatCount },
        players: new Map([[session.accountId, expect.any(Object)]]),
        appearance: { shogi: "clear", reversi: "standard", gomoku: "standard" },
      });
    },
  );
});
