import { lobbyGame, type LobbyGame } from "#lib/lobby/catalog.ts";
import { howToPlayPages } from "#lib/how-to-play/pages.ts";
import { practiceName } from "#lib/practice/match.ts";

export const ogpWidth = 1200;
export const ogpHeight = 630;
export const ogpImageVersion = 3;
export const ogpImageExtension = "jpg";

export const homeMeta = {
  title: "TetraBoard | 四人将棋・四人リバーシをブラウザで無料対戦",
  description:
    "四人将棋・四人リバーシ・四人五目並べなど6つのボードゲームをブラウザで無料対戦。登録不要でCPUや友達とすぐ遊べます。公開ルームの観戦も楽しめます。",
};

type PageMetaInput = {
  title: string;
  description?: string;
  game?: LobbyGame;
  noindex?: boolean;
  ogTitle?: string;
};

export function pageMeta(
  url: Pick<URL, "origin" | "pathname">,
  { title, description = homeMeta.description, game }: PageMetaInput,
) {
  return {
    title,
    description,
    url: `${url.origin}${url.pathname}`,
    image: `${url.origin}/ogp/${game?.id ?? "tetraboard"}.${ogpImageExtension}?v=${ogpImageVersion}`,
    imageAlt: game
      ? `${game.name}の盤と TetraBoard のロゴ`
      : "TetraBoard のロゴと 6 つのゲームの盤",
  };
}

export const feedbackMeta = {
  title: "不具合・ご意見 | TetraBoard",
  description: "気づいたことをお寄せください。運営が読みます。個別の返信はしていません。",
  noindex: true,
};

export function roomMeta(gameId: string | undefined): PageMetaInput {
  const game = gameId ? lobbyGame(gameId) : undefined;
  const room = game ? `${game.name}のルーム` : "ルーム";
  return {
    title: `${room} | TetraBoard`,
    description: `ブラウザで遊べる${room}です。リンクから参加・観戦できます。`,
    game,
    noindex: true,
  };
}

export function practiceMeta(game: LobbyGame): PageMetaInput {
  return {
    title: `${practiceName}・${game.name} | TetraBoard`,
    description: `${game.name}を CPU と練習できます。登録なしで、ブラウザですぐ遊べます。`,
    game,
  };
}

export function matchMeta(gameId: string): PageMetaInput {
  const game = lobbyGame(gameId);
  return {
    title: `${game ? `${game.name}の対局` : "対局の再生"} | TetraBoard`,
    description: game
      ? `${game.name}の対局を、棋譜で 1 手ずつ振り返れます。`
      : "対局を、棋譜で 1 手ずつ振り返れます。",
    game,
    noindex: true,
  };
}

export function rulesMeta(game: LobbyGame): PageMetaInput {
  const { title, description } = howToPlayPages.find(({ gameId }) => gameId === game.id)!;
  return { title, description, game };
}

export function lobbyMeta(game: LobbyGame): PageMetaInput {
  return { ...lobbyCopy[game.id], game };
}

const lobbyCopy: Record<LobbyGame["id"], Pick<PageMetaInput, "title" | "description">> = {
  "four-shogi": {
    title: "四人将棋（4人将棋）をブラウザで無料対戦｜登録不要 | TetraBoard",
    description:
      "9×9の盤を4人で囲む将棋、四人将棋（4人将棋）。無料・登録不要で、CPU戦も友達との対局もブラウザですぐ始められ、シングルス・ダブルスに対応。",
  },
  "four-reversi": {
    title: "四人リバーシ（4人オセロ）をブラウザで無料対戦 | TetraBoard",
    description:
      "四人リバーシ（4人オセロ）をブラウザで無料対戦。登録・インストール不要で、CPUとの一人プレイや友人との4人対局を楽しめます。シングルス・ダブルスに対応し、公開ルームの観戦や対局後の棋譜閲覧もできます。",
  },
  "four-gomoku": {
    title: "四人五目並べをブラウザで無料対戦 | TetraBoard",
    description:
      "四人五目並べをブラウザで無料対戦。登録・インストール不要で、黒・白・赤・青の4色で五連を目指します。CPUとの一人プレイや友人との4人対局、シングルス・ダブルスに対応。公開ルームの観戦や対局後の棋譜閲覧も楽しめます。",
  },
  shogi: {
    title: "将棋ゲームを無料で2人対戦｜オンライン・Webブラウザで友達と・登録不要 | TetraBoard",
    description:
      "二人用の将棋ゲームをWebブラウザで無料オンライン対戦。ダウンロード・登録不要で、招待URLから友達と対局できます。CPU戦でひとりでも練習できます。スマホでもPCでも遊べ、対局の棋譜も見られます。",
  },
  reversi: {
    title: "リバーシを無料でオンライン対戦｜友達と2人・CPU戦・登録不要 | TetraBoard",
    description:
      "リバーシ（オセロと同じ遊び方）をブラウザで無料オンライン対戦。登録不要で、招待URLを送るだけで友達と2人で遊べます。CPU戦でひとりでも練習できます。スマホでもPCでも遊べ、棋譜も見られます。",
  },
  gomoku: {
    title: "五目並べを無料で2人対戦｜オンライン・Webブラウザで友達と・登録不要 | TetraBoard",
    description:
      "二人用の五目並べ（五目ならべ）をWebブラウザで無料オンライン対戦。登録・インストール不要で、招待URLから友達と遊べます。CPU戦でひとりでも練習でき、黒には禁手があります。スマホでもPCでも遊べ、対局の棋譜も見られます。",
  },
};
