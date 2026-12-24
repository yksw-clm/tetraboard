import type { LobbyGame } from "#lib/lobby/catalog.ts";
import type { PageMetaInput } from "#lib/shell/page-meta.ts";
import { practiceName } from "./match.ts";

export function practiceMeta(game: LobbyGame): PageMetaInput {
  return {
    title: `${practiceName}・${game.name} | TetraBoard`,
    description: `${game.name}を CPU と練習できます。登録なしで、ブラウザですぐ遊べます。`,
    game,
  };
}
