import type { LobbyGame } from "#lib/lobby/catalog.ts";
import { ratingSystem } from "./open-games.ts";

export type CountKind = "wins" | "matches" | "knockouts";
export type RankingKind = CountKind | "rating";
export type RankingPeriod = "month" | "all";

export function rankingKinds(game: LobbyGame) {
  const win = game.seats === 4 ? "優勝" : "勝利";
  const options: { value: RankingKind; label: string; short: string; unit: string }[] = [
    { value: "wins", label: win + "数", short: win, unit: "回" },
    { value: "matches", label: "対局数", short: "対局", unit: "局" },
  ];
  if (game.id === "four-shogi")
    options.push({ value: "knockouts", label: "撃破数", short: "撃破", unit: "人" });
  if (ratingSystem(game.id))
    options.unshift({ value: "rating", label: "レート", short: "レート", unit: "" });
  return options;
}

export function rankingMonth(now: number) {
  return new Date(now + 9 * 60 * 60 * 1000).toISOString().slice(0, 7);
}

export function rankingHref(gameId: string, type: RankingKind, period: RankingPeriod) {
  return `/games/${gameId}/ranking?type=${type}&period=${period}`;
}
