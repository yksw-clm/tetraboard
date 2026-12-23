import { afterEach, expect, test, vi } from "vitest";
import { browserOf, clientErrorsResponse, routeOf } from "./http";

const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) CriOS/131.0 Safari/604.1";
const payload = {
  kind: "error",
  route: "/rooms/private-room",
  name: "bad name!",
  message: 'failed "private" on foo@example.com https://example.com/asset.js?secret',
  source: "/_app/asset.js:1:10",
  stack: [
    "/_app/asset.js:1:10",
    "https://example.com/foreign.js",
    "/_app/asset.js?secret",
    "/rooms/abcd1234ef:1:1",
    "/users/@someone:1:1",
  ],
  path: "/rooms/private-room",
};

function post(body: unknown, userAgent = iphone) {
  return new Request("https://example.com/api/client-errors", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "User-Agent": userAgent,
      "CF-Connecting-IP": "192.0.2.1",
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

function deps(success = true) {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const limit = vi.fn<(options: { key: string }) => Promise<{ success: boolean }>>(async () => ({
    success,
  }));
  return { limiter: { limit }, limit, warn };
}

afterEach(() => {
  vi.restoreAllMocks();
});

test("必要な項目だけを伏せて記録し、IP は上限のキーにだけ使う", async () => {
  const d = deps();
  const response = await clientErrorsResponse(post(payload), d);
  expect(response.status).toBe(204);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(d.limit).toHaveBeenCalledWith({ key: "client-error:192.0.2.1" });
  expect(d.warn).toHaveBeenCalledExactlyOnceWith({
    event: "client_error",
    kind: "error",
    route: "unknown",
    name: "Error",
    message: 'failed "…" on <email> /asset.js',
    source: "/_app/asset.js:1:10",
    stack: ["/_app/asset.js:1:10"],
    browser: "ios 18",
    device: "smartphone",
  });
});

test("伏せ直したメッセージにもビルド済みのファイル名が残る", async () => {
  const d = deps();
  await clientErrorsResponse(
    post({
      ...payload,
      message:
        "Failed to fetch dynamically imported module: /_app/immutable/chunks/D1zGj9Z9.js /rooms/abcd1234ef",
    }),
    d,
  );
  expect(d.warn).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      message:
        "Failed to fetch dynamically imported module: /_app/immutable/chunks/D1zGj9Z9.js /rooms/<id>",
    }),
  );
});

test("開き直しても起動できなかった記録（boot）を受け、知らない kind は受けない", async () => {
  const d = deps();
  const boot = {
    ...payload,
    kind: "boot",
    name: "script",
    message: "",
    source: "/_app/immutable/entry/start.X.js",
    stack: [],
  };
  await clientErrorsResponse(post(boot), d);
  expect(d.warn).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      kind: "boot",
      name: "script",
      source: "/_app/immutable/entry/start.X.js",
    }),
  );
  d.warn.mockClear();
  await clientErrorsResponse(post({ ...boot, kind: "reload" }), d);
  expect(d.warn).not.toHaveBeenCalled();
});

test.each([
  ["形が違う本文", { ...payload, stack: "not an array" }, iphone],
  ["上限を超えた本文", { ...payload, pad: "文".repeat(700) }, iphone],
  ["ブラウザでない要求", payload, "curl/8.7.1"],
])("%s は件数に数えずに 204 を返す", async (_label, body, ua) => {
  const d = deps();
  expect((await clientErrorsResponse(post(body, ua), d)).status).toBe(204);
  expect(d.limit).not.toHaveBeenCalled();
  expect(d.warn).not.toHaveBeenCalled();
});

test("上限を超えた要求と上限の確かめに失敗した要求は記録しない", async () => {
  const d = deps(false);
  expect((await clientErrorsResponse(post(payload), d)).status).toBe(204);
  d.limit.mockRejectedValueOnce(new Error("unavailable"));
  expect((await clientErrorsResponse(post(payload), d)).status).toBe(204);
  expect(d.warn).not.toHaveBeenCalled();
});

test("ルートの ID はグループやパラメータも含めて確かめる", () => {
  expect(routeOf("/(app)")).toBe("/(app)");
  expect(routeOf("/(app)/login")).toBe("/(app)/login");
  expect(routeOf("/rooms/[roomId]")).toBe("/rooms/[roomId]");
  expect(routeOf("/login")).toBe("unknown");
  expect(routeOf("/rooms/actual-room")).toBe("unknown");
  expect(routeOf("")).toBe("");
});

test.each([
  [iphone, "ios 18"],
  ["Mozilla/5.0 (iPad; CPU OS 17_7) FxiOS/98.0", "ios 17"],
  ["Mozilla/5.0 Chrome/131.0 Edg/131.0", "edge 131"],
  ["Mozilla/5.0 Chrome/130.0 SamsungBrowser/27.0", "samsung 27"],
  ["Mozilla/5.0 Firefox/133.0", "firefox 133"],
  ["Mozilla/5.0 FxiOS/133.0", "firefox 133"],
  ["Mozilla/5.0 Chrome/131.0 Safari/537.36", "chrome 131"],
  ["Mozilla/5.0 CriOS/131.0 Safari/537.36", "chrome 131"],
  ["Mozilla/5.0 Version/17.2 Safari/605.1.15", "safari 17"],
  ["Mozilla/5.0", "other"],
])("ブラウザの種類と大きい版を決める（%s）", (ua, expected) => {
  expect(browserOf(ua)).toBe(expected);
});
