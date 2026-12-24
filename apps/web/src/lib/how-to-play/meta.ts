import type { LobbyGame } from "#lib/lobby/catalog.ts";
import type { PageMetaInput } from "#lib/shell/page-meta.ts";
import { howToPlayPages } from "./pages.ts";

export function rulesMeta(game: LobbyGame): PageMetaInput {
  const { title, description } = howToPlayPages.find(({ gameId }) => gameId === game.id)!;
  return { title, description, game };
}
