import { TICKET_PROTOCOL, TICKET_PROTOCOL_PREFIX } from "@tetraboard/realtime-api";
import { env, exports } from "cloudflare:workers";
import { expect, onTestFinished, test, vi } from "vitest";
import worker from "../src/index.ts";
import { START_SWITCH_NAME } from "../src/start-switch.ts";
import { readTicket } from "../src/ticket-request.ts";
import { handleRequest } from "../src/ws-route.ts";
import { ticketProtocolHeaders } from "./socket-headers.ts";

vi.hoisted(() => vi.resetModules());
vi.mock("@tetraboard/rating/public", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tetraboard/rating/public")>()),
  isRatedOpen: (id: string) => id === "reversi",
}));

const validTicket = "9".repeat(13) + "a".repeat(43);

function requestFor(path: string, ip?: string, method = "GET"): Request {
  const headers = new Headers();
  if (ip !== undefined) headers.set("CF-Connecting-IP", ip);
  return new Request(`https://example.com${path}`, { headers, method });
}

function fakeDeps(success: boolean) {
  const response = new Response("room");
  const fetch = vi.fn<(request: Request) => Promise<Response>>(async () => response);
  const getByName = vi.fn<(name: string) => { fetch: typeof fetch }>(() => ({ fetch }));
  const limit = vi.fn<(options: { key: string }) => Promise<{ success: boolean }>>(async () => ({
    success,
  }));
  return { limiter: { limit }, rooms: { getByName }, fetch, response };
}

test.each(["/ws/rooms/x", "/ws/rated/reversi", "/ws/other"])(
  "上限を超えた %s はルームを呼ぶ前に断る",
  async (path) => {
    const deps = fakeDeps(false);
    const response = await handleRequest(requestFor(path), deps);
    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("60");
    expect(response.body).toBeNull();
    expect(deps.limiter.limit).toHaveBeenCalledOnce();
    expect(deps.rooms.getByName).not.toHaveBeenCalled();
  },
);

test("上限内のリクエストをルームに渡す", async () => {
  const deps = fakeDeps(true);
  const request = requestFor("/ws/rooms/x", "203.0.113.5");
  expect(await handleRequest(request, deps)).toBe(deps.response);
  expect(deps.limiter.limit).toHaveBeenCalledExactlyOnceWith({ key: "ws:203.0.113.5" });
  expect(deps.rooms.getByName).toHaveBeenCalledExactlyOnceWith("x");
  expect(deps.fetch).toHaveBeenCalledExactlyOnceWith(request);
});

test.each(["/", "/api/x"])("%s は上限を数えずに 404 を返す", async (path) => {
  const deps = fakeDeps(true);
  expect((await handleRequest(requestFor(path), deps)).status).toBe(404);
  expect(deps.limiter.limit).not.toHaveBeenCalled();
  expect(deps.rooms.getByName).not.toHaveBeenCalled();
});

test.each([
  ["/ws/rooms/x", "POST"],
  ["/ws/other", "GET"],
  ["/ws/rooms/%FF", "GET"],
])("形の合わない /ws/ へのリクエストも数える（%s %s）", async (path, method) => {
  const deps = fakeDeps(true);
  expect((await handleRequest(requestFor(path, undefined, method), deps)).status).toBe(404);
  expect(deps.limiter.limit).toHaveBeenCalledOnce();
  expect(deps.rooms.getByName).not.toHaveBeenCalled();
});

test("Worker の binding が実際に上限をかける", async () => {
  const url = "https://example.com/ws/rooms/missing-rate-limit-room";
  const headers = { "CF-Connecting-IP": "198.51.100.77", Upgrade: "websocket" };

  // 窓の切り替わりをまたいでも上限を超える回数を試す。
  let status: number | undefined;
  for (let attempt = 0; attempt < 121; attempt += 1) {
    status = (await exports.default.fetch(url, { headers })).status;
    if (status === 429) break;
    expect([401, 404]).toContain(status);
  }
  expect(status).toBe(429);
});

const switchPath = "/ws/_start-switch";

function randomKey(): string {
  return crypto.randomUUID().replaceAll("-", "");
}

function switchRequest(ip: string, key?: string, body?: string, path = switchPath): Request {
  const headers = new Headers({ "CF-Connecting-IP": ip });
  if (key !== undefined) headers.set("Authorization", `Bearer ${key}`);
  if (body !== undefined) headers.set("Content-Type", "application/json");
  return new Request(`https://example.com${path}`, {
    headers,
    ...(body === undefined ? {} : { method: "POST", body }),
  });
}

test("秘密がないか短いと、スイッチの入口を開けない", async () => {
  const key = randomKey().slice(1);
  const request = switchRequest("203.0.113.10", key);
  for (const START_SWITCH_KEY of [undefined, key]) {
    const response = await worker.fetch(request, { ...env, START_SWITCH_KEY } as Env);
    expect(response.status).toBe(404);
    expect(response.body).toBeNull();
  }
});

test("合言葉は Authorization で確かめ、停止と再開の状態を返す", async () => {
  const key = randomKey();
  const ip = "203.0.113.11";
  const bindings = { ...env, START_SWITCH_KEY: key };
  const startSwitch = exports.StartSwitch.getByName(START_SWITCH_NAME);
  await startSwitch.resume();
  onTestFinished(async () => {
    await startSwitch.resume();
  });

  const wrong = await worker.fetch(switchRequest(ip, randomKey()), bindings);
  expect(wrong.status).toBe(404);
  const query = await worker.fetch(
    switchRequest(ip, undefined, undefined, `${switchPath}?key=${key}`),
    bindings,
  );
  expect(query.status).toBe(404);

  const now = Date.now();
  const stopped = await worker.fetch(switchRequest(ip, key, '{"paused":true}'), bindings);
  expect(stopped.status).toBe(200);
  expect(stopped.headers.get("Cache-Control")).toBe("no-store");
  const state = await stopped.json<{ paused: boolean; pausedUntil: number }>();
  expect(state.paused).toBe(true);
  expect(state.pausedUntil).toBeGreaterThanOrEqual(now + 43_200_000);
  expect(state.pausedUntil).toBeLessThanOrEqual(Date.now() + 43_200_000);

  const current = await worker.fetch(switchRequest(ip, key), bindings);
  expect(current.status).toBe(200);
  expect(current.headers.get("Cache-Control")).toBe("no-store");
  expect(await current.json()).toEqual(state);

  const resumed = await worker.fetch(switchRequest(ip, key, '{"paused":false}'), bindings);
  expect(resumed.status).toBe(200);
  expect(resumed.headers.get("Cache-Control")).toBe("no-store");
  expect(await resumed.json()).toEqual({ paused: false, pausedUntil: null });
});

/**
 * 本物の binding は壁時計の分にそろえた窓で数えるため、埋める途中で分をまたぐと数が戻る。
 * ここでは 5 回までを通す数え役に差し替え、数え方だけを確かめる。本物の binding が上限を
 * かけることは「Worker の binding が実際に上限をかける」で、上限の値は cloudflare.config.test.ts で確かめる。
 */
function countingLimiter(limit: number) {
  const keys: string[] = [];
  return {
    keys,
    async limit({ key }: { key: string }) {
      keys.push(key);
      return { success: keys.filter((counted) => counted === key).length <= limit };
    },
  };
}

test("認証前に接続元ごとに数え、6 回目で断る。WebSocket の上限は別に数える", async () => {
  const key = randomKey();
  const ip = "203.0.113.12";
  const limiter = countingLimiter(5);
  const bindings = { ...env, START_SWITCH_KEY: key, START_SWITCH_RATE_LIMITER: limiter };
  for (let attempt = 0; attempt < 5; attempt += 1) {
    expect((await worker.fetch(switchRequest(ip), bindings)).status).toBe(404);
  }
  const limited = await worker.fetch(switchRequest(ip, key), bindings);
  expect(limited.status).toBe(429);
  expect(limited.headers.get("Retry-After")).toBe("60");
  expect((await worker.fetch(switchRequest("203.0.113.13", key), bindings)).status).toBe(200);
  expect((await worker.fetch(requestFor("/ws/rooms/unknown-room", ip), bindings)).status).toBe(426);
  expect(limiter.keys).toEqual([...Array<string>(6).fill(ip), "203.0.113.13"]);
});

test.each(["{", '{"paused":"true"}', "{}"])(
  "停止するかどうかが読めない本文は 400 を返す（%s）",
  async (body) => {
    const key = randomKey();
    const bindings = { ...env, START_SWITCH_KEY: key };
    expect((await worker.fetch(switchRequest("203.0.113.14", key, body), bindings)).status).toBe(
      400,
    );
  },
);

test("レート戦は上限を確かめてから 1 つの待ち行列に渡す", async () => {
  const deps = fakeDeps(true);
  const queues = fakeDeps(true);
  const request = new Request("https://example.com/ws/rated/reversi", {
    headers: { Upgrade: "websocket", ...ticketProtocolHeaders(validTicket) },
  });
  expect(await handleRequest(request, { ...deps, queues: queues.rooms })).toBe(queues.response);
  expect(deps.limiter.limit).toHaveBeenCalledOnce();
  expect(queues.rooms.getByName).toHaveBeenCalledExactlyOnceWith("rated");
  expect(queues.fetch).toHaveBeenCalledExactlyOnceWith(request);
});

test.each(["/ws/rooms/x", "/ws/rated/reversi"])(
  "%s の内部要求は、クエリに券を足さずにそのまま渡す",
  async (path) => {
    const deps = fakeDeps(true);
    const protocol = `${TICKET_PROTOCOL},  ${TICKET_PROTOCOL_PREFIX}${validTicket}`;
    const request = new Request(`https://example.com${path}?other=1`, {
      headers: { Upgrade: "websocket", "Sec-WebSocket-Protocol": protocol },
    });
    expect(await handleRequest(request, { ...deps, queues: deps.rooms })).toBe(deps.response);
    expect(deps.fetch).toHaveBeenCalledOnce();
    const forwarded = deps.fetch.mock.calls[0]![0];
    expect(new URL(forwarded.url).searchParams.has("ticket")).toBe(false);
    expect(new URL(forwarded.url).searchParams.get("other")).toBe("1");
    expect(forwarded.headers.get("Sec-WebSocket-Protocol")).toBe(protocol);
    expect(forwarded.headers.get("Upgrade")).toBe("websocket");
  },
);

test("サブプロトコルの券の形が違うと待ち行列を呼ぶ前に断る", async () => {
  const deps = fakeDeps(true);
  const request = new Request("https://example.com/ws/rated/reversi", {
    headers: { Upgrade: "websocket", ...ticketProtocolHeaders("x") },
  });
  expect((await handleRequest(request, { ...deps, queues: deps.rooms })).status).toBe(401);
  expect(deps.rooms.getByName).not.toHaveBeenCalled();
});

test.each(["/ws/rated/shogi", "/ws/rated/unknown"])(
  "レート戦の %s は待ち行列を呼ぶ前に 404 を返す",
  async (path) => {
    const deps = fakeDeps(true);
    const queues = fakeDeps(true);
    const request = new Request(`https://example.com${path}`, {
      headers: { Upgrade: "websocket", ...ticketProtocolHeaders(validTicket) },
    });
    const response = await handleRequest(request, { ...deps, queues: queues.rooms });
    expect(response.status).toBe(404);
    expect(queues.rooms.getByName).not.toHaveBeenCalled();
  },
);

test.each(["", `?ticket=${validTicket}`])(
  "サブプロトコルの券がないレート戦要求は待ち行列を呼ぶ前に 401 を返す（%s）",
  async (query) => {
    const deps = fakeDeps(true);
    const queues = fakeDeps(true);
    const request = new Request(`https://example.com/ws/rated/reversi${query}`, {
      headers: { Upgrade: "websocket" },
    });
    const response = await handleRequest(request, { ...deps, queues: queues.rooms });
    expect(response.status).toBe(401);
    expect(queues.rooms.getByName).not.toHaveBeenCalled();
  },
);

/** 券を読んで 101 を返すが、応答にサブプロトコルを付けない Durable Object。 */
function objectWithoutProtocol(read = readTicket) {
  const received: ReturnType<typeof readTicket>[] = [];
  const object = {
    async fetch(request: Request) {
      const ticket = read(request);
      received.push(ticket);
      if (ticket === null) return new Response(null, { status: 401 });
      const { 0: client, 1: server } = new WebSocketPair();
      server.accept();
      return new Response(null, { status: 101, webSocket: client });
    },
  };
  return { received, getByName: vi.fn<(name: string) => typeof object>(() => object) };
}

test.each(["/ws/rooms/x", "/ws/rated/reversi"])(
  "サブプロトコルの券は、そのまま Durable Object に届き、応答に tetraboard.v1 が付く（%s）",
  async (path) => {
    const room = objectWithoutProtocol();
    const { limiter } = fakeDeps(true);
    const request = new Request(`https://example.com${path}`, {
      headers: {
        Upgrade: "websocket",
        ...ticketProtocolHeaders(validTicket),
      },
    });
    const response = await handleRequest(request, { limiter, rooms: room, queues: room });
    expect(response.status).toBe(101);
    expect(response.webSocket).not.toBeNull();
    expect(response.headers.get("Sec-WebSocket-Protocol")).toBe(TICKET_PROTOCOL);
    expect(room.received).toEqual([validTicket]);
  },
);

test("旧版のルームがクエリだけの券で 101 を返しても応答にサブプロトコルを付けない", async () => {
  const rooms = objectWithoutProtocol((request) => new URL(request.url).searchParams.get("ticket"));
  const { limiter } = fakeDeps(true);
  const request = new Request(`https://example.com/ws/rooms/x?ticket=${validTicket}`, {
    headers: { Upgrade: "websocket" },
  });
  const response = await handleRequest(request, { limiter, rooms });
  expect(rooms.received).toEqual([validTicket]);
  expect(response.status).toBe(101);
  expect(response.webSocket).not.toBeNull();
  expect(response.headers.get("Sec-WebSocket-Protocol")).toBeNull();
});
