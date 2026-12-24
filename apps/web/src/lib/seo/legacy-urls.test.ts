import { readdirSync, statSync } from "node:fs";
import { expect, test } from "vitest";
import { lobbyGames } from "#lib/lobby/catalog.ts";
import { avatarPresets, avatarUrl } from "#lib/profile/avatars.ts";
import { ogpImageExtension, ogpImageVersion } from "#lib/shell/page-meta.ts";
import { isLegacyGone, legacyGoneRoute } from "./legacy-gone.ts";
import { legacyRedirect, legacyRedirectMaxAge, legacyUrls } from "./legacy-urls.ts";

const games = lobbyGames.map(({ id }) => id);
const origin = "https://tetraboard.net";
const query = "?from=old%20site&from=card";
const routes = new Set(
  readdirSync(new URL("../../routes/", import.meta.url), { recursive: true, encoding: "utf8" })
    .filter((file) => /(?:^|\/)\+(?:page\.svelte|page\.server\.ts|server\.ts)$/.test(file))
    .map((file) => ("/" + file).replace(/\/\([^/]+\)/g, "").replace(/\/\+[^/]+$/, "") || "/"),
);

// 新版のルートを URL の形の正規表現にする。410 の回り先（legacyGoneRoute）は除く。
const routePatterns = [...routes]
  .filter((route) => route !== legacyGoneRoute)
  .map(
    (route) =>
      new RegExp(`^${route.replace(/\[\.\.\.[^\]]+\]/g, ".+").replace(/\[[^\]]+\]/g, "[^/]+")}$`),
  );
const hasRoute = (path: string) => routePatterns.some((pattern) => pattern.test(path));
const hasStatic = (path: string) =>
  statSync(new URL(`../../../static${path}`, import.meta.url), {
    throwIfNoEntry: false,
  })?.isFile() ?? false;
// TB-78（利用規約とプライバシーポリシー）が入るまでルートがない。切り替えの前に要る（docs/cutover.md の前提）。
const waitingForTb78 = ["/terms", "/privacy"];

function expectGoneMatchesTable(pathname: string, expected: boolean) {
  const path = pathname.replace(/\/$/, "") || "/";
  const gone = legacyUrls.find((row) => row.path.test(path))?.action === 410;
  expect(isLegacyGone(pathname)).toBe(gone);
  expect(gone).toBe(expected);
}

function expectRedirect(
  path: string,
  expected: string,
  ratedOpen?: Parameters<typeof legacyRedirect>[1],
) {
  const url = new URL(origin + path);
  expectGoneMatchesTable(url.pathname, false);
  const response = legacyRedirect(url, ratedOpen);
  expect(response?.status).toBe(301);
  expect(response?.headers.get("Cache-Control")).toBe(`public, max-age=${legacyRedirectMaxAge}`);
  expect(response?.headers.get("Location")).toBe(expected);
  const target = new URL(expected, origin);
  expect(legacyRedirect(target, ratedOpen)).toBeNull();
  expect(hasRoute(target.pathname) || hasStatic(target.pathname)).toBe(true);
}

test.each(
  games.flatMap((id) => [
    [id, "rankings", `/games/${id}/ranking`] as const,
    [id, "tournaments", `/tournaments?game=${id}`] as const,
  ]),
)("%s の旧ロビーの %s タブを %s へ直接転送する", (id, tab, destination) => {
  expect.hasAssertions();
  for (const suffix of ["", "/"]) {
    expectRedirect(`/games/${id}${suffix}?lobbyTab=${tab}&from=old&matchmaking=1`, destination);
  }
});

test.each(games)("%s の旧レート戦を現在の設定に従って転送する", (id) => {
  expect.hasAssertions();
  for (const suffix of ["", "/"]) {
    const search = id === "four-shogi" ? "?from=old&rated=1" : "?from=old";
    expectRedirect(`/games/${id}${suffix}?matchmaking=1&from=old`, `/games/${id}${search}`);
  }
});

test.each([
  ["/games/four-shogi", "matchmaking=1&from=old", "four-shogi"],
  ["/games/four-reversi/matchmaking", "from=old", "four-reversi"],
  ["/games/shogi/matchmaking", "from=old", "shogi"],
] as const)("%s の転送先はレート戦の公開状態で変わる", (path, search, id) => {
  expect.hasAssertions();
  for (const suffix of ["", "/"]) {
    const source = `${path}${suffix}?${search}`;
    expectRedirect(source, `/games/${id}?from=old&rated=1`, (gameId) => gameId === id);
    expectRedirect(source, `/games/${id}?from=old`, () => false);
    expectRedirect(
      `${source}&rated=0&rated=1`,
      `/games/${id}?from=old&rated=1`,
      (gameId) => gameId === id,
    );
  }
});

test.each(["", "0", "01", "true"])("matchmaking=%s は転送しない", (value) => {
  expect(legacyRedirect(new URL(`/games/four-shogi?matchmaking=${value}`, origin))).toBeNull();
});

test.each([
  "/profile?next=https://evil.example/",
  "/games/four-shogi?matchmaking=1&returnTo=//evil.example",
  "/games/game-x?url=https%3A%2F%2Fevil.example",
  "/guest/name/",
])("%s は同じサイトのパスへ転送する", (path) => {
  const location = legacyRedirect(new URL(origin + path))?.headers.get("Location");
  expect(location).toMatch(/^\/(?!\/)/);
  expect(new URL(location!, origin).origin).toBe(origin);
});

test("先頭が // のパスは旧 URL の表に当たらない", () => {
  expect(legacyRedirect(new URL(origin + "//evil.example/profile"))).toBeNull();
});

test("ほかのタブは今のゲームページで答える", () => {
  expect(legacyRedirect(new URL("/games/shogi?lobbyTab=rooms", origin))).toBeNull();
});

test.each([
  ["/index.html", "/"],
  ...games.map((id) => [`/games/${id}/index.html`, `/games/${id}`] as const),
  ["/games/four-shogi/rules/index.html", "/games/four-shogi/rules"],
  ["/how-to-play", "/"],
  ["/how-to-play/index.html", "/"],
  ["/games/four-reversi/matchmaking", "/games/four-reversi"],
  ["/games/shogi/matchmaking", "/games/shogi"],
  ["/profile", "/account"],
  ["/games/game-x", "/games/four-reversi"],
  ["/guest/name", "/games/four-reversi"],
  ["/account/setup", "/account"],
  ["/account/settings", "/settings"],
  ["/account/deletion", "/settings/account-deletion"],
  [
    "/api/avatars/AAAAAAAA-BBBB-4000-8000-CCCCCCCCCCCC",
    "/api/images/avatars/aaaaaaaa-bbbb-4000-8000-cccccccccccc",
  ],
  ...avatarPresets.map(
    ({ id }) => [`/api/avatars/${id}`, avatarUrl({ kind: "preset", id })] as const,
  ),
  ...[...games, "tetraboard"].map(
    (id) =>
      [`/assets/ogp/${id}.png`, `/ogp/${id}.${ogpImageExtension}?v=${ogpImageVersion}`] as const,
  ),
] as const)("%s を %s へ直接転送する", (path, destination) => {
  expect(legacyUrls.find((row) => row.path.test(path))?.action).toBe(301);
  for (const suffix of ["", "/"]) {
    for (const search of ["", query]) {
      const expected =
        destination + (destination.includes("?") && search ? `&${search.slice(1)}` : search);
      expectRedirect(path + suffix + search, expected);
    }
  }
});

test.each([
  "/posts",
  "/posts/old/topic",
  ...games.map((id) => `/games/${id}/posts`),
  "/sitemap-posts.xml",
  "/daily",
  "/daily/123",
  "/daily/123/og.png",
])("%s は 410 の画面で答え、新版のルートを隠さない", (path) => {
  expect(legacyUrls.find((row) => row.path.test(path))?.action).toBe(410);
  // 終わった機能を新版で作り直したら、この行を表から消す（ADR 0088 の決定 3）。
  expect(hasRoute(path)).toBe(false);
  for (const suffix of ["", "/"]) {
    expectGoneMatchesTable(path + suffix, true);
    expect(legacyRedirect(new URL(origin + path + suffix + query))).toBeNull();
  }
});

test.each([
  ...[
    "/",
    ...games.flatMap((id) => [`/games/${id}`, `/games/${id}/practice`, `/games/${id}/rules`]),
    "/rooms/old-room",
    "/tournaments",
    "/tournaments/123",
    "/login",
    "/account",
    "/feedback",
    "/updates",
    "/updates/old-id",
    "/users/@clover",
    "/terms",
    "/privacy",
    "/favicon.ico",
    "/apple-touch-icon.png",
    "/robots.txt",
    "/sitemap.xml",
    "/admin",
  ].map((path) => ({ path, action: "keep" })),
  ...["/matches/old", "/account/matches/old", "/players/old"].map((path) => ({
    path,
    action: "D1",
  })),
  ...[
    "/supporter",
    "/account/supporter",
    "/assets/packed.abcd.js",
    "/api/avatars/unknown",
    "/api/avatars/unknown/extra",
    "/four-shogi/formations",
    "/four-shogi/formations/old",
    "/lobby/chat",
    "/lobby/chat/reports",
  ].map((path) => ({ path, action: 404 })),
])("$path の扱いは $action で、ルートに渡す", ({ path, action }) => {
  expect(legacyUrls.find((row) => row.path.test(path))?.action).toBe(action);
  for (const suffix of ["", "/"]) {
    expect(legacyRedirect(new URL(origin + path + suffix + query))).toBeNull();
    expectGoneMatchesTable(path + suffix, false);
  }
  // 同じ URL のまま新版が答える行と D1 の行は、ルートか静的ファイルがなければならない（TB-78 待ちを除く）。
  // 404 の行は、新版のルートを旧版の扱いで隠していないこと。
  const served = action === 404 ? false : !waitingForTb78.includes(path);
  expect(hasRoute(path) || hasStatic(path)).toBe(served);
});

test("410 の回り先のルートがある", () => {
  expect(routes.has(legacyGoneRoute)).toBe(true);
});

test.each(["/board", "/board/123", "/board/new", "/sitemap-board.xml", "/sitemap-board-1.xml"])(
  "%s は旧 URL の扱いに当たらない",
  (path) => {
    expect(hasRoute(path)).toBe(true);
    expect(legacyUrls.find((row) => row.path.test(path))).toBeUndefined();
    expectGoneMatchesTable(path, false);
    expect(legacyRedirect(new URL(path, origin))).toBeNull();
  },
);

test.each([
  "/posts-old",
  "/games/unknown/posts",
  ...games.map((id) => `/games/${id}/posts/old`),
  "/sitemap-posts-1.xml",
  "/daily-old",
  "/daily/today",
  "/daily/123/og.jpg",
  "/daily/123//",
  "//posts",
])("%s は 410 の形に近くても回さない", (path) => {
  expect.hasAssertions();
  for (const suffix of ["", "/"]) expectGoneMatchesTable(path + suffix, false);
});
