export type GateStage = "stage1" | "stage2" | "maintenance";

export function isGateStage(value: string | undefined): value is GateStage {
  return value === "stage1" || value === "stage2" || value === "maintenance";
}

// 旧版 f282d2d8 の protocol/src/games.ts と matchmaking.ts。
const games = "(?:four-reversi|four-shogi|reversi|shogi|gomoku|four-gomoku)";
const ratedGames = "(?:four-reversi|four-shogi|reversi|shogi)";
// 掲示板の画面と API は旧版の gameIds をそのまま使う。
const boardGames = games;
const id = "[^/]+";
const number = "[0-9]+";

const blockedPosts = new RegExp(
  "^/(?:api/)?(?:" +
    [
      "rooms",
      "rooms/" + number + "/(?:players|registration)",
      "matchmaking/" + id + "/join",
      // 旧版の大会 ID は数値に変換して解釈するため、ID の表記では絞らない。
      "tournaments/" + id + "/(?:entries|queue)",
      "auth/sign-in/social",
      "account/login-providers/link",
      "account/deletion/(?:reauth|reauth-provider|confirm)",
    ].join("|") +
    ")/?$",
);

export function stopsRegistration(path: string, method: string): boolean {
  return method === "POST" && blockedPosts.test(path);
}

// docs/gatekeeper.md の表と合わせる。API の末尾スラッシュは旧版の入口に合わせる。
const pages = [
  /^\/(?:index\.html)?$/,
  new RegExp("^/games/" + games + "(?:/|/index\\.html)?$"),
  /^\/(?:games\/four-shogi\/rules|how-to-play)(?:\/|\/index\.html)?$/,
  new RegExp("^/games/" + games + "/practice/?$"),
  /^\/(?:terms|privacy)$/,
  new RegExp("^/(?:posts(?:/" + number + ")?|games/" + boardGames + "/posts)/?$"),
  /^\/account(?:\/matches\/[^/]+)?\/?$/,
  /^\/matches\/[^/]+\/?$/,
  /^\/(?:players\/[^/]+|users\/(?:@|%40)[^/]+)\/?$/,
  /^\/updates(?:\/[^/]+)?\/?$/,
  /^\/(?:sitemap\.xml|sitemap-posts\.xml|robots\.txt)$/,
  /^\/(?:assets\/.+|four-shogi\/formations\/.+|favicon\.ico|apple-touch-icon\.png)$/,
];

const apiPaths = [
  /^\/api\/healthz$/,
  /^\/api\/account\/(?:session|legal)$/,
  /^\/api\/lobby\/(?:game-ratings|matches|rooms)$/,
  new RegExp("^/api/(?:games/" + boardGames + "/posts|posts(?:/" + id + "(?:/replies)?)?)$"),
  /^\/api\/announcements(?:\/[^/]+)?$/,
  /^\/api\/(?:account\/)?matches(?:\/[^/]+(?:\/replay)?)?$/,
  /^\/api\/account\/(?:stats|four-shogi\/formation-stats)$/,
  new RegExp("^/api/games/(?:" + ratedGames + "/rankings/rating|" + games + "/rankings)$"),
  /^\/api\/player-profile$/,
  /^\/api\/players\/[^/]+\/(?:game-ratings|tournament-wins|matches|supporter-badge)$/,
  /^\/api\/avatars\/[^/]+$/,
];

export function canRead(path: string, query: URLSearchParams): boolean {
  if (path === "/api/lobby/rooms" && query.has("view")) return false;
  if (path === "/api/player-profile" && query.getAll("source").includes("room")) return false;
  return (path.startsWith("/api/") ? apiPaths : pages).some((pattern) => pattern.test(path));
}

const ambiguousPath = /%2f|%2e|%5c|\\|\/\//i;

export function isAmbiguousPath(path: string): boolean {
  // 多重に符号化された区切りも一覧に渡さない。
  return ambiguousPath.test(path.replace(/%(?:25)+/gi, "%"));
}

export function normalizedPath(path: string): string | null {
  try {
    const decoded = decodeURIComponent(path)
      .replace(/\\/g, "/")
      .replace(/\/{2,}/g, "/");
    // 復号で露出した . と .. も、旧版のアセット処理と同じように解決する。
    return new URL(decoded, "https://assets.invalid").pathname;
  } catch {
    return null;
  }
}
