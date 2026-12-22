import { rulesPath } from "#lib/how-to-play/pages.ts";
import { lobbyGames } from "#lib/lobby/catalog.ts";

export const indexablePaths = [
  "/",
  ...lobbyGames.map(({ id }) => `/games/${id}`),
  ...lobbyGames.map(({ id }) => rulesPath(id)),
  ...lobbyGames.map(({ id }) => `/games/${id}/practice`),
];
