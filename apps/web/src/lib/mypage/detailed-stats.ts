import type { LobbyMode } from "#lib/lobby/catalog.ts";
import type { MatchResult } from "#lib/mypage/records.ts";
import type { AvatarRef } from "#lib/profile/avatars.ts";

export const statsPeriods = ["all", "year", "3m"] as const;
export type StatsPeriod = (typeof statsPeriods)[number];
export type StatsQuery = { gameId: string; mode: LobbyMode; period: StatsPeriod; now: number };

export const endingKinds = [
  "checkmate",
  "stones",
  "five",
  "resigned",
  "timeout",
  "left",
  "unknown",
  "other",
] as const;
export type EndingKind = (typeof endingKinds)[number];
export type Ending = { kind: EndingKind; count: number };
export type Opponent = {
  name: string;
  avatar: AvatarRef;
  premium?: true;
  accountId?: string;
  games: number;
  win: number;
  draw: number;
  loss: number;
};
type RatingPoint = { at: number; rating: number };
export type RatingSummary = {
  placement: number | null;
  current: number | null;
  peak: RatingPoint | null;
  points: RatingPoint[];
};
type ResultCount = { result: MatchResult; count: number };

export interface DetailedStats {
  gameId: string;
  mode: LobbyMode;
  period: StatsPeriod;
  total: number;
  results: ResultCount[];
  bestStreak: number;
  averageRank: number | null;
  turns: { order: number; results: ResultCount[] }[];
  endings: { kind: "two"; win: Ending[]; loss: Ending[] } | { kind: "four"; eliminated: Ending[] };
  opponents: Opponent[];
  rating: RatingSummary | null;
}

type StatsGame = { id: string; seats: number };

export function parseStatsQuery(url: URL, games: readonly StatsGame[]): StatsQuery {
  const game = games.find(({ id }) => id === url.searchParams.get("game")) ?? games[0]!;
  return {
    gameId: game.id,
    mode: game.seats === 4 && url.searchParams.get("mode") === "doubles" ? "doubles" : "singles",
    period: statsPeriods.find((period) => period === url.searchParams.get("period")) ?? "all",
    now: Date.now(),
  };
}

function object(value: unknown): Record<string, unknown> | undefined {
  if (value !== null && typeof value === "object" && !Array.isArray(value))
    return value as Record<string, unknown>;
}

function forfeit(reason: unknown): EndingKind | null {
  switch (reason) {
    case "resigned":
    case "timeout":
      return reason;
    case "left":
    case "disconnected":
      return "left";
    default:
      return null;
  }
}

export function classifyEnding(gameId: string, detail: string, ownSeat: number): EndingKind | null {
  let outcome;
  try {
    outcome = object(JSON.parse(detail));
  } catch {
    // 古い棋譜や形が壊れた記録も数えられるようにする。
  }
  const reason = outcome?.reason;
  const eliminations = Array.isArray(outcome?.eliminations) ? outcome.eliminations : [];
  switch (gameId) {
    case "shogi":
      return reason === "checkmate" ? reason : (forfeit(reason) ?? "other");
    case "reversi":
    case "gomoku": {
      if (gameId === "reversi" && (reason === "board_full" || reason === "all_passed"))
        return "stones";
      if (gameId === "gomoku" && reason === "five") return "five";
      if (reason !== "last_player") return "other";
      const first = eliminations[0];
      if (
        outcome?.eliminations === undefined ||
        (Array.isArray(outcome.eliminations) && !eliminations.length)
      )
        return "unknown";
      return forfeit(object(first)?.reason) ?? "other";
    }
    case "four-shogi":
    case "four-reversi": {
      const own = eliminations.map(object).find((entry) => entry?.seat === ownSeat)?.reason;
      if (typeof own !== "string") return null;
      return gameId === "four-shogi" && own === "checkmate" ? own : (forfeit(own) ?? "other");
    }
    case "four-gomoku":
      return Array.isArray(outcome?.seatReasons) ? forfeit(outcome.seatReasons[ownSeat]) : null;
    default:
      return null;
  }
}

export function longestWinStreak(results: Iterable<MatchResult>): number {
  let longest = 0;
  let streak = 0;
  for (const result of results) {
    streak = result === "win" || result === 1 ? streak + 1 : 0;
    longest = Math.max(longest, streak);
  }
  return longest;
}

/** 両端を除いた点を区間に分け、区間ごとの最低と最高を元の順に残す。 */
export function thinPoints(points: RatingPoint[], limit: number): RatingPoint[] {
  if (points.length <= limit || points.length <= 2) return points;
  const buckets = Math.floor((limit - 2) / 2);
  const kept = [points[0]!];
  const interior = points.length - 2;
  for (let bucket = 0; bucket < buckets; bucket++) {
    const from = 1 + Math.floor((interior * bucket) / buckets);
    const to = 1 + Math.floor((interior * (bucket + 1)) / buckets);
    let low = from;
    let high = from;
    for (let index = from + 1; index < to; index++) {
      if (points[index]!.rating < points[low]!.rating) low = index;
      if (points[index]!.rating > points[high]!.rating) high = index;
    }
    kept.push(points[Math.min(low, high)]!);
    if (low !== high) kept.push(points[Math.max(low, high)]!);
  }
  kept.push(points.at(-1)!);
  return kept;
}
