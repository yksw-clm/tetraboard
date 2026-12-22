import { usageGameIds, type UsageDataPoint } from "@tetraboard/usage-events";
import { lobbyGames } from "#lib/lobby/catalog.ts";
import { expect, test, vi } from "vitest";
import { deviceOf, jstDay, screenOf, usageResponse } from "./http";

const iphone =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const mac =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";
// 日本時間の 2026-12-22 21:00（UTC 12:00）。
const now = Date.UTC(2026, 11, 22, 12, 0, 0);

function post(body: unknown, init: { userAgent?: string | null; cookie?: string } = {}) {
  const userAgent = init.userAgent === undefined ? iphone : init.userAgent;
  return new Request("https://next.tetraboard.net/api/usage", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "CF-Connecting-IP": "192.0.2.1",
      ...(userAgent === null ? {} : { "User-Agent": userAgent }),
      ...(init.cookie ? { Cookie: init.cookie } : {}),
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

function limitMock(success: boolean) {
  return vi.fn<(options: { key: string }) => Promise<{ success: boolean }>>(async () => ({
    success,
  }));
}

function deps(success = true, visitSuccess = success) {
  const writeDataPoint = vi.fn<(point: UsageDataPoint) => void>();
  const limit = limitMock(success);
  const visitLimit = limitMock(visitSuccess);
  return {
    usage: { writeDataPoint },
    limiter: { limit },
    visitLimiter: { limit: visitLimit },
    now,
    writeDataPoint,
    limit,
    visitLimit,
  };
}

test("その日の最初の訪問は印を付けて数え、2 回目は印を出さない", async () => {
  const first = deps();
  const response = await usageResponse(post({ type: "visit", path: "/games/reversi" }), first);
  expect(response.status).toBe(204);
  expect(first.visitLimit).toHaveBeenCalledWith({ key: "usage:192.0.2.1" });
  expect(first.limit).not.toHaveBeenCalled();
  expect(first.writeDataPoint).toHaveBeenCalledWith({
    indexes: ["visit"],
    blobs: ["visit", "reversi", "game", "smartphone"],
    doubles: [0, 0, 0, 0, 0, 0, 1, 0, 0],
  });
  const cookie = response.headers.get("Set-Cookie");
  expect(cookie).toMatch(
    /^__Host-seen=2026-12-22; HttpOnly; SameSite=Lax; Path=\/; Max-Age=10800; Secure$/,
  );

  const second = deps();
  const again = await usageResponse(
    post({ type: "visit", path: "/" }, { userAgent: mac, cookie: "__Host-seen=2026-12-22" }),
    second,
  );
  expect(again.headers.get("Set-Cookie")).toBeNull();
  expect(second.writeDataPoint).toHaveBeenCalledWith({
    indexes: ["visit"],
    blobs: ["visit", "", "lobby", "pc"],
    doubles: [0, 0, 0, 0, 0, 0, 0, 0, 0],
  });

  // 前の日の印なら、その日の最初として数え直す。
  const nextDay = deps();
  const fresh = await usageResponse(
    post({ type: "visit", path: "/" }, { cookie: "__Host-seen=2026-12-21" }),
    nextDay,
  );
  expect(fresh.headers.get("Set-Cookie")).toMatch(/^__Host-seen=2026-12-22;/);
  expect(nextDay.writeDataPoint.mock.calls[0]?.[0].doubles[6]).toBe(1);
});

test("計測していない環境では、何も書かず Cookie も出さない", async () => {
  const { limiter, visitLimiter } = deps();
  const response = await usageResponse(post({ type: "visit", path: "/" }), {
    usage: undefined,
    limiter,
    visitLimiter,
    now,
  });
  expect(response.status).toBe(204);
  expect(response.headers.get("Set-Cookie")).toBeNull();
  expect(limiter.limit).not.toHaveBeenCalled();
  expect(visitLimiter.limit).not.toHaveBeenCalled();
});

test.each([
  ["User-Agent なし", null],
  ["bot", "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"],
  ["headless", "Mozilla/5.0 (X11; Linux x86_64) HeadlessChrome/140.0 Safari/537.36"],
  ["ブラウザーでない", "curl/8.7.1"],
])("ブラウザーらしくない要求は数えない（%s）", async (_label, userAgent) => {
  const d = deps();
  const response = await usageResponse(post({ type: "visit", path: "/" }, { userAgent }), d);
  expect(response.status).toBe(204);
  expect(response.headers.get("Set-Cookie")).toBeNull();
  expect(d.writeDataPoint).not.toHaveBeenCalled();
});

test("上限を超えた要求は数えない", async () => {
  const d = deps(false);
  const response = await usageResponse(post({ type: "visit", path: "/" }), d);
  expect(response.status).toBe(204);
  expect(response.headers.get("Set-Cookie")).toBeNull();
  expect(d.writeDataPoint).not.toHaveBeenCalled();
});

test("訪問と練習対局は別の上限で数える", async () => {
  // 訪問の上限を超えても、練習対局は数える。
  const visitFull = deps(true, false);
  await usageResponse(post({ type: "visit", path: "/" }), visitFull);
  await usageResponse(post({ type: "practice_started", gameId: "reversi", level: 1 }), visitFull);
  expect(visitFull.writeDataPoint.mock.calls.map(([point]) => point.blobs[0])).toEqual([
    "practice_started",
  ]);
  expect(visitFull.limit).toHaveBeenCalledTimes(1);
  expect(visitFull.visitLimit).toHaveBeenCalledTimes(1);

  // 練習対局の上限を超えても、訪問は数える。
  const practiceFull = deps(false, true);
  await usageResponse(post({ type: "visit", path: "/" }), practiceFull);
  await usageResponse(
    post({ type: "practice_started", gameId: "reversi", level: 1 }),
    practiceFull,
  );
  expect(practiceFull.writeDataPoint.mock.calls.map(([point]) => point.blobs[0])).toEqual([
    "visit",
  ]);
});

test("形の違う本文は上限に数えない", async () => {
  const d = deps();
  await usageResponse(post({ type: "click", path: "/" }), d);
  expect(d.limit).not.toHaveBeenCalled();
  expect(d.visitLimit).not.toHaveBeenCalled();
});

test.each([
  ["JSON でない", "{"],
  ["配列", [{ type: "visit", path: "/" }]],
  ["知らない種類", { type: "click", path: "/" }],
  ["/ で始まらないパス", { type: "visit", path: "https://example.com/" }],
  ["管理画面", { type: "visit", path: "/admin/reports" }],
  ["API", { type: "visit", path: "/api/account" }],
  ["長すぎるパス", { type: "visit", path: `/${"a".repeat(200)}` }],
  ["大きすぎる本文", { type: "visit", path: "/", pad: "x".repeat(600) }],
  ["知らないゲーム", { type: "practice_started", gameId: "chess", level: 1 }],
  ["選べない強さ", { type: "practice_started", gameId: "reversi", level: 9 }],
  ["強さが文字", { type: "practice_started", gameId: "reversi", level: "1" }],
  [
    "知らない結果",
    { type: "practice_ended", gameId: "reversi", level: 1, result: "won", durationMs: 1 },
  ],
  [
    "負の長さ",
    { type: "practice_ended", gameId: "reversi", level: 1, result: "finished", durationMs: -1 },
  ],
])("形の違う本文は数えない（%s）", async (_label, body) => {
  const d = deps();
  const response = await usageResponse(post(body), d);
  expect(response.status).toBe(204);
  expect(response.headers.get("Set-Cookie")).toBeNull();
  expect(d.writeDataPoint).not.toHaveBeenCalled();
});

test("練習対局の始まりと終わりを数え、席の数はゲームから決める", async () => {
  const started = deps();
  await usageResponse(
    post({ type: "practice_started", gameId: "four-reversi", level: 2 }),
    started,
  );
  expect(started.writeDataPoint).toHaveBeenCalledWith({
    indexes: ["practice_started"],
    blobs: ["practice_started", "four-reversi", "2", ""],
    doubles: [1, 3, 0, 0, 0, 4, 0, 0, 0],
  });

  const ended = deps();
  const response = await usageResponse(
    post({
      type: "practice_ended",
      gameId: "reversi",
      level: 3,
      result: "abandoned",
      durationMs: 1e12,
    }),
    ended,
  );
  // 練習対局は訪問の印を出さない。
  expect(response.headers.get("Set-Cookie")).toBeNull();
  expect(ended.writeDataPoint).toHaveBeenCalledWith({
    indexes: ["practice_ended"],
    blobs: ["practice_ended", "reversi", "3", "abandoned"],
    doubles: [1, 1, 24 * 60 * 60 * 1000, 0, 0, 2, 0, 0, 0],
  });
});

test("書き込みに失敗しても 204 を返す", async () => {
  const d = deps();
  d.writeDataPoint.mockImplementation(() => {
    throw new Error("unavailable");
  });
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  const response = await usageResponse(post({ type: "visit", path: "/" }), d);
  expect(response.status).toBe(204);
  expect(error).toHaveBeenCalled();
  error.mockRestore();
});

test("パスから画面とゲームを決める", () => {
  expect(screenOf("/")).toEqual({ screen: "lobby", gameId: "" });
  expect(screenOf("/games/shogi")).toEqual({ screen: "game", gameId: "shogi" });
  expect(screenOf("/games/shogi/practice")).toEqual({ screen: "practice", gameId: "shogi" });
  expect(screenOf("/games/gomoku/rules")).toEqual({ screen: "rules", gameId: "gomoku" });
  expect(screenOf("/games/unknown")).toEqual({ screen: "game", gameId: "" });
  expect(screenOf("/rooms/abc")).toEqual({ screen: "room", gameId: "" });
  expect(screenOf("/matches/abc")).toEqual({ screen: "match", gameId: "" });
  expect(screenOf("/users/abc")).toEqual({ screen: "player", gameId: "" });
  expect(screenOf("/settings")).toEqual({ screen: "account", gameId: "" });
  expect(screenOf("/login")).toEqual({ screen: "login", gameId: "" });
  expect(screenOf("/premium")).toEqual({ screen: "premium", gameId: "" });
  expect(screenOf("/terms")).toEqual({ screen: "other", gameId: "" });
  expect(screenOf("/admin")).toBeNull();
  expect(screenOf("/dev/board")).toBeNull();
});

test("User-Agent から端末の種類を決める", () => {
  expect(deviceOf(iphone)).toBe("smartphone");
  expect(deviceOf(mac)).toBe("pc");
  expect(deviceOf("Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X)")).toBe("tablet");
  expect(deviceOf("Mozilla/5.0 (Linux; Android 15; SM-X710) Safari/537.36")).toBe("tablet");
  expect(deviceOf("Mozilla/5.0 (Linux; Android 15; Pixel 9) Mobile Safari/537.36")).toBe(
    "smartphone",
  );
});

test("日本時間の日付と翌 0 時までの秒数", () => {
  expect(jstDay(Date.UTC(2026, 11, 22, 14, 59, 59))).toEqual({
    day: "2026-12-22",
    secondsLeft: 1,
  });
  expect(jstDay(Date.UTC(2026, 11, 22, 15, 0, 0))).toEqual({
    day: "2026-12-23",
    secondsLeft: 86400,
  });
});

test("ロビーのゲームは、どれも計測に書けるゲームの ID になっている", () => {
  for (const game of lobbyGames) expect(usageGameIds).toContain(game.id);
});
