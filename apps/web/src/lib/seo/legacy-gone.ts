import { lobbyGames } from "#lib/lobby/catalog.ts";

export const games = lobbyGames.map(({ id }) => id).join("|");
export const gamePath = `/games/(${games})`;

export const legacyGonePatterns = [
  /^\/posts(?:\/.*)?$/,
  new RegExp(`^${gamePath}/posts$`),
  /^\/sitemap-posts\.xml$/,
  /^\/daily(?:\/\d+(?:\/og\.png)?)?$/,
];

/** 410 の行に当たったときに見せるルート。`hooks.ts` の `reroute` でここへ回し、エラーページで出す。 */
export const legacyGoneRoute = "/legacy-gone";

export function normalizeLegacyPath(pathname: string) {
  return pathname.replace(/\/$/, "") || "/";
}

/** 旧版で終わった機能のパスか。末尾のスラッシュがあっても同じ。 */
export function isLegacyGone(pathname: string) {
  const path = normalizeLegacyPath(pathname);
  return legacyGonePatterns.some((pattern) => pattern.test(path));
}
