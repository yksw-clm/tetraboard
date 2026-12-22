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

/** 待ち行列の券の形（期限の 13 桁と乱数）。 */
export function isQueueTicket(token: string): boolean {
  return /^\d{13}[A-Za-z0-9_-]{43}$/.test(token);
}
