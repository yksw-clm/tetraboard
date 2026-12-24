import type { LobbyGame } from "#lib/lobby/catalog.ts";

export type RulesGameId = LobbyGame["id"];

export function rulesPath(gameId: RulesGameId) {
  return `/games/${gameId}/rules`;
}
