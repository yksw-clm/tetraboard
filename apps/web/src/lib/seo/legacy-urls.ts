import { ratingSystem } from "#lib/rating/open-games.ts";
import { lobbyGames } from "#lib/lobby/catalog.ts";
import { avatarIdPattern, avatarPresets, avatarUrl } from "#lib/profile/avatars.ts";
import { ogpImageExtension, ogpImageVersion } from "#lib/shell/page-meta.ts";

const games = lobbyGames.map(({ id }) => id).join("|");
const gamePath = `/games/(${games})`;
const gameLobbyPath = new RegExp(`^${gamePath}$`);

type LegacyUrl = { path: RegExp } & (
  | { action: 301; destination: string | ((path: string) => string) }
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
  ...avatarPresets.map(({ id }) => ({
    path: new RegExp(`^/api/avatars/${id}$`),
    action: 301 as const,
    destination: avatarUrl({ kind: "preset", id }),
  })),
  {
    path: new RegExp(`^/api/avatars/(${avatarIdPattern.source.slice(1, -1)})$`, "i"),
    action: 301,
    destination: (path) =>
      `/api/images/avatars/${path.slice("/api/avatars/".length).toLowerCase()}`,
  },
  { path: /^\/api\/avatars(?:\/.*)?$/, action: 404 },
  {
    path: new RegExp(`^/assets/ogp/(${games}|tetraboard)\\.png$`),
    action: 301,
    destination: `/ogp/$1.${ogpImageExtension}?v=${ogpImageVersion}`,
  },
  { path: /^\/tournaments(?:\/\d+)?$/, action: "keep" },
  { path: /^\/posts(?:\/.*)?$/, action: 410 },
  { path: new RegExp(`^${gamePath}/posts$`), action: 410 },
  { path: /^\/sitemap-posts\.xml$/, action: 410 },
  { path: /^\/daily(?:\/\d+(?:\/og\.png)?)?$/, action: 410 },
  { path: /^\/$/, action: "keep" },
  { path: /^\/updates(?:\/[^/]+)?$/, action: "keep" },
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

/** 410 の行に当たったときに見せるルート。`hooks.ts` の `reroute` でここへ回し、エラーページで出す。 */
export const legacyGoneRoute = "/legacy-gone";

/**
 * 旧版の 301 をブラウザが覚える時間（秒）。`Cache-Control` がない 301 は、ブラウザがいつまでも覚える。
 * 旧パスを新版で使い直したときに届くよう、1 日にする。検索エンジンは、この値にかかわらず恒久の転送として扱う。
 */
export const legacyRedirectMaxAge = 86_400;

function legacyRow(pathname: string) {
  const path = pathname.replace(/\/$/, "") || "/";
  return { path, row: legacyUrls.find(({ path: pattern }) => pattern.test(path)) };
}

/** 旧版で終わった機能のパスか。末尾のスラッシュがあっても同じ。 */
export function isLegacyGone(pathname: string) {
  return legacyRow(pathname).row?.action === 410;
}

export function legacyRedirect(url: URL): Response | null {
  const { path, row } = legacyRow(url.pathname);
  // ほかの旧 URL と同じく hooks で転送し、セッションや公開ルームを読む前に答える。
  if (url.searchParams.get("lobbyTab") === "rankings") {
    const gameId = gameLobbyPath.exec(path)?.[1];
    if (gameId && ratingSystem(gameId)) return redirectResponse(`${path}/ranking`);
  }
  if (row?.action !== 301) return null;
  const destination =
    typeof row.destination === "string"
      ? path.replace(row.path, row.destination)
      : row.destination(path);
  const search = url.search && (destination.includes("?") ? `&${url.search.slice(1)}` : url.search);
  return redirectResponse(destination + search);
}

function redirectResponse(location: string): Response {
  return new Response(null, {
    status: 301,
    headers: {
      Location: location,
      "Cache-Control": `public, max-age=${legacyRedirectMaxAge}`,
    },
  });
}
