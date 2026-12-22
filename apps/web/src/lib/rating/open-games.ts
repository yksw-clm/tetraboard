import { isRatedOpen, type RatingSystem } from "@tetraboard/rating/public";
import { lobbyGame, lobbyGames } from "#lib/lobby/catalog.ts";

/**
 * レートを出すゲームの方式。レート戦を開いていないか、方式のないゲームなら null。
 * 方式はゲームの定義の `rating` と同じ値を catalog に持つ（ADR 0122 の決定 1）。
 */
export function ratingSystem(gameId: string): RatingSystem | null {
  const rating = lobbyGame(gameId)?.rating;
  return rating && rating !== "none" && isRatedOpen(gameId) ? rating : null;
}

/** レートを出すゲーム。ロビーの並びの順。 */
export function ratedGames() {
  return lobbyGames.filter(({ id }) => ratingSystem(id) !== null);
}
