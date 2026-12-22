import { readdirSync, statSync } from "node:fs";
import { expect, test } from "vitest";
import { lobbyGames } from "#lib/lobby/catalog.ts";
import { ogpImageExtension, ogpImageVersion } from "#lib/shell/page-meta.ts";
import { legacyRedirect, legacyUrls } from "./legacy-urls.ts";

const games = lobbyGames.map(({ id }) => id);
const origin = "https://tetraboard.net";
const query = "?from=old%20site&from=card";
const routes = new Set(
  readdirSync(new URL("../../routes/", import.meta.url), { recursive: true, encoding: "utf8" })
    .filter((file) => /(?:^|\/)\+(?:page\.svelte|server\.ts)$/.test(file))
    .map((file) => ("/" + file).replace(/\/\([^/]+\)/g, "").replace(/\/\+[^/]+$/, "") || "/"),
);

test.each([
  ["/index.html", "/"],
  ...games.map((id) => [`/games/${id}/index.html`, `/games/${id}`] as const),
  ["/games/four-shogi/rules/index.html", "/games/four-shogi/rules"],
  ["/how-to-play", "/"],
  ["/how-to-play/index.html", "/"],
  ["/games/four-reversi/matchmaking", "/games/four-reversi"],
  ["/games/shogi/matchmaking", "/games/shogi"],
  ["/account/setup", "/account"],
  ["/account/settings", "/settings"],
  ["/account/deletion", "/settings/account-deletion"],
  ...[...games, "tetraboard"].map(
    (id) =>
      [`/assets/ogp/${id}.png`, `/ogp/${id}.${ogpImageExtension}?v=${ogpImageVersion}`] as const,
  ),
] as const)("%s を %s へ直接転送する", (path, destination) => {
  expect(legacyUrls.find((row) => row.path.test(path))?.action).toBe(301);
  for (const suffix of ["", "/"]) {
    for (const search of ["", query]) {
      const response = legacyRedirect(new URL(path + suffix + search, origin));
      expect(response?.status).toBe(301);
      const expected =
        destination + (destination.includes("?") && search ? `&${search.slice(1)}` : search);
      expect(response?.headers.get("Location")).toBe(expected);
      const target = new URL(expected, origin);
      expect(legacyRedirect(target)).toBeNull();
      const route = target.pathname.replace(/^\/games\/[^/]+/, "/games/[gameId]");
      expect(
        routes.has(route) ||
          statSync(new URL(`../../../static${target.pathname}`, import.meta.url), {
            throwIfNoEntry: false,
          })?.isFile(),
      ).toBe(true);
    }
  }
});

test.each([
  "/tournaments",
  "/tournaments/123",
  "/posts",
  "/posts/old/topic",
  ...games.map((id) => `/games/${id}/posts`),
  "/sitemap-posts.xml",
  "/daily",
  "/daily/123",
  "/daily/123/og.png",
  "/updates",
  "/updates/old/topic",
])("%s は 410 を返す", async (path) => {
  expect(legacyUrls.find((row) => row.path.test(path))?.action).toBe(410);
  for (const suffix of ["", "/"]) {
    const response = legacyRedirect(new URL(origin + path + suffix + query));
    expect(response?.status).toBe(410);
    expect(response?.headers.get("Location")).toBeNull();
    expect(response?.headers.get("Content-Type")).toBe("text/plain; charset=utf-8");
    expect(response?.headers.get("X-Robots-Tag")).toBe("noindex");
    expect(await response?.text()).toBe("このページは終了しました。");
  }
});

test.each([
  ...[
    "/",
    ...games.flatMap((id) => [`/games/${id}`, `/games/${id}/practice`, `/games/${id}/rules`]),
    "/rooms/old-room",
    "/login",
    "/account",
    "/feedback",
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
    "/four-shogi/formations",
    "/four-shogi/formations/old",
  ].map((path) => ({ path, action: 404 })),
])("$path の扱いは $action で、ルートに渡す", ({ path, action }) => {
  expect(legacyUrls.find((row) => row.path.test(path))?.action).toBe(action);
  for (const suffix of ["", "/"]) {
    expect(legacyRedirect(new URL(origin + path + suffix + query))).toBeNull();
  }
});
