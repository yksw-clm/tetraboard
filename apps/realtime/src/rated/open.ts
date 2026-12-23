import { isRatedOpen, ratedQueueSettings } from "@tetraboard/rating/public";
import { findGame } from "../games.ts";

/** レート戦を開いていて、レートの方式のあるゲームか（ADR 0125 決定 1）。 */
export function isQueueOpen(gameId: string): gameId is keyof typeof ratedQueueSettings {
  const game = findGame(gameId);
  return (
    game !== null &&
    game.rating !== "none" &&
    Object.hasOwn(ratedQueueSettings, gameId) &&
    isRatedOpen(gameId)
  );
}
