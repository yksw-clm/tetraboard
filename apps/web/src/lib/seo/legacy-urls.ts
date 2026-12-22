import { lobbyGames } from "#lib/lobby/catalog.ts";
import { ogpImageExtension, ogpImageVersion } from "#lib/shell/page-meta.ts";

const games = lobbyGames.map(({ id }) => id).join("|");
const gamePath = `/games/(${games})`;

type LegacyUrl = { path: RegExp } & (
  | { action: 301; destination: string }
  | { action: 410 | "keep" | "D1" | 404 }
);

export const legacyUrls: readonly LegacyUrl[] = [
  { path: /^\/index\.html$/, action: 301, destination: "/" },
  { path: new RegExp(`^${gamePath}/index\\.html$`), action: 301, destination: "/games/$1" },
  {
    path: /^\/games\/four-shogi\/rules\/index\.html$/,
    action: 301,
    destination: "/games/four-shogi/rules",
  },
  { path: /^\/how-to-play(?:\/index\.html)?$/, action: 301, destination: "/" },
  { path: /^\/games\/(four-reversi|shogi)\/matchmaking$/, action: 301, destination: "/games/$1" },
  { path: /^\/account\/setup$/, action: 301, destination: "/account" },
  { path: /^\/account\/settings$/, action: 301, destination: "/settings" },
  { path: /^\/account\/deletion$/, action: 301, destination: "/settings/account-deletion" },
  {
    path: new RegExp(`^/assets/ogp/(${games}|tetraboard)\\.png$`),
    action: 301,
    destination: `/ogp/$1.${ogpImageExtension}?v=${ogpImageVersion}`,
  },
  { path: /^\/tournaments(?:\/\d+)?$/, action: 410 },
  { path: /^\/posts(?:\/.*)?$/, action: 410 },
  { path: new RegExp(`^${gamePath}/posts$`), action: 410 },
  { path: /^\/sitemap-posts\.xml$/, action: 410 },
  { path: /^\/daily(?:\/\d+(?:\/og\.png)?)?$/, action: 410 },
  { path: /^\/updates(?:\/.*)?$/, action: 410 },
  { path: /^\/$/, action: "keep" },
  { path: new RegExp(`^${gamePath}(?:/practice|/rules)?$`), action: "keep" },
  { path: /^\/rooms\/[^/]+$/, action: "keep" },
  { path: /^\/(login|account|feedback|terms|privacy|admin)$/, action: "keep" },
  { path: /^\/users\/@[^/]+$/, action: "keep" },
  { path: /^\/(favicon\.ico|apple-touch-icon\.png|robots\.txt|sitemap\.xml)$/, action: "keep" },
  { path: /^\/(?:account\/)?matches\/[^/]+$/, action: "D1" },
  { path: /^\/players\/[^/]+$/, action: "D1" },
  { path: /^\/(?:account\/)?supporter$/, action: 404 },
  { path: /^\/assets(?:\/.*)?$/, action: 404 },
  { path: /^\/four-shogi\/formations(?:\/.*)?$/, action: 404 },
];

export function legacyRedirect(url: URL): Response | null {
  const path = url.pathname.replace(/\/$/, "") || "/";
  const row = legacyUrls.find(({ path: pattern }) => pattern.test(path));
  if (row?.action === 301) {
    const destination = path.replace(row.path, row.destination);
    const search =
      url.search && (destination.includes("?") ? `&${url.search.slice(1)}` : url.search);
    return new Response(null, { status: 301, headers: { Location: destination + search } });
  }
  if (row?.action === 410) {
    return new Response("このページは終了しました。", {
      status: 410,
      headers: { "Content-Type": "text/plain; charset=utf-8", "X-Robots-Tag": "noindex" },
    });
  }
  return null;
}
