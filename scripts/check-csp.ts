// 主な画面を Chromium と WebKit で開き、CSP の違反と予定外の誤りがないことを確かめる（ADR 0094）。
// 新しい画面や、外の提供元（画像、音、通信の行き先、スクリプト）を足すときに流し、要る画面は fixtures に足す。
// 使い方: bun run --filter @tetraboard/web db:migrate で手元の D1 に migration を当て、
// bun run dev で起動してから、リポジトリのルートで bun scripts/check-csp.ts を実行する。
// ゲストで 6 ゲームのルームを作って開く。管理画面は管理者でないときの 404 だけを見るので、
// 管理者の画面は ADMIN_ACCOUNT_IDS に自分を入れて手で開く。
import assert from "node:assert/strict";
import { chromium, request, webkit } from "playwright";

const origin = "http://localhost:5173";
const games = ["gomoku", "reversi", "shogi", "four-gomoku", "four-reversi", "four-shogi"];
const api = await request.newContext({
  baseURL: origin,
  extraHTTPHeaders: { Origin: origin },
  maxRedirects: 0,
});
const fixtures: { path: string; label: string; status: number }[] = [];
let storageState: Awaited<ReturnType<typeof api.storageState>>;
try {
  assert.equal((await api.post("/api/session/guest")).status(), 201);
  const { account } = await (await api.get("/api/session")).json();
  for (const gameId of games) {
    const room = await api.post("/api/rooms", { data: { gameId } });
    assert.equal(room.status(), 201, `${gameId} のルームを作れませんでした。`);
    const { roomId } = await room.json();
    fixtures.push(
      { path: `/rooms/${roomId}`, label: `${gameId} の対局`, status: 200 },
      { path: `/games/${gameId}/practice`, label: `${gameId} の練習`, status: 200 },
    );
  }
  fixtures.push(
    { path: "/login", label: "ログイン", status: 200 },
    { path: "/settings", label: "設定", status: 200 },
    { path: "/admin", label: "管理画面（ゲストには非表示）", status: 404 },
    { path: `/users/${encodeURIComponent(account.id)}`, label: "プレイヤー", status: 200 },
    { path: "/daily/123", label: "なくなったページ", status: 410 },
    { path: "/tb109-missing", label: "ないページ", status: 404 },
  );
  storageState = await api.storageState();
} finally {
  await api.dispose();
}

for (const engine of [chromium, webkit]) {
  const browser = await engine.launch();
  try {
    const context = await browser.newContext({ storageState });
    await context.route("**/*", (route) =>
      new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
    );
    for (const { path, label, status } of fixtures) {
      const page = await context.newPage();
      page.setDefaultTimeout(8000);
      const errors: (string | number)[] = [];
      page.on("pageerror", (error) => errors.push(error.name));
      page.on("console", (message) => {
        if (message.type() === "error" && !message.text().startsWith("Failed to load resource:")) {
          errors.push(message.text().startsWith("CSP:") ? message.text() : "console.error");
        }
      });
      page.on("response", (response) => {
        if (response.status() >= 400 && !response.request().isNavigationRequest()) {
          errors.push(response.status());
        }
      });
      await page.addInitScript(() => {
        document.addEventListener("securitypolicyviolation", (event) => {
          console.error(`CSP: ${event.effectiveDirective}`);
        });
      });
      const socket = path.startsWith("/rooms/")
        ? page.waitForEvent("websocket", (connection) =>
            new URL(connection.url()).pathname.startsWith("/ws/"),
          )
        : undefined;
      const [response] = await Promise.all([page.goto(origin + path), socket]);
      assert.equal(response?.status(), status, label);
      assert.match(
        (await response?.headerValue("content-security-policy")) ?? "",
        /script-src .*'nonce-/,
      );
      if (socket || path.endsWith("/practice")) {
        await page.getByRole("group", { name: "盤", exact: true }).waitFor({ state: "attached" });
      }
      assert.deepEqual(errors, [], label);
      await page.close();
      console.log(`${engine.name()}: ${label} (${status})`);
    }
  } finally {
    await browser.close();
  }
}
