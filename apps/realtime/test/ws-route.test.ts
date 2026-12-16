import { exports } from "cloudflare:workers";
import { expect, test, vi } from "vitest";
import { handleRequest, rateLimitKey } from "../src/ws-route.ts";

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

test.each(["/ws/rooms/x", "/ws/other"])("上限を超えた %s はルームを呼ぶ前に断る", async (path) => {
  const deps = fakeDeps(false);
  const response = await handleRequest(requestFor(path), deps);
  expect(response.status).toBe(429);
  expect(response.headers.get("Retry-After")).toBe("60");
  expect(response.body).toBeNull();
  expect(deps.limiter.limit).toHaveBeenCalledOnce();
  expect(deps.rooms.getByName).not.toHaveBeenCalled();
});

test("上限内のリクエストをルームに渡す", async () => {
  const deps = fakeDeps(true);
  const request = requestFor("/ws/rooms/x", "203.0.113.5");
  expect(await handleRequest(request, deps)).toBe(deps.response);
  expect(deps.limiter.limit).toHaveBeenCalledExactlyOnceWith({ key: rateLimitKey(request) });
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

test.each([
  ["203.0.113.5", "ws:203.0.113.5"],
  ["2001:db8::1", "ws:2001:db8:0:0::/64"],
  ["2001:0db8:0000:0000:ffff::2", "ws:2001:db8:0:0::/64"],
  ["2001:DB8::1", "ws:2001:db8:0:0::/64"],
  ["2001:db8:0:1::1", "ws:2001:db8:0:1::/64"],
  ["1.2.3.4", "ws:1.2.3.4"],
  ["::ffff:1.2.3.4", "ws:1.2.3.4"],
  ["::ffff:102:304", "ws:1.2.3.4"],
  ["::ffff:1.2.3.5", "ws:1.2.3.5"],
  ["2001:::db8", "ws:2001:::db8"],
  ["", "ws:unknown"],
  [undefined, "ws:unknown"],
])("接続元 %s のキーを %s にする", (ip, expected) => {
  expect(rateLimitKey(requestFor("/", ip))).toBe(expected);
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
