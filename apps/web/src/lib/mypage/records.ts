import type { MatchFilter } from "#lib/records/match-kind.ts";
import type { AvatarRef } from "#lib/profile/avatars.ts";

import type { LobbyMode } from "#lib/lobby/catalog.ts";

export const outcomeLabels = { win: "勝ち", draw: "引き分け", loss: "負け" } as const;
export type Outcome = keyof typeof outcomeLabels;
export type MatchResult = Outcome | number;

export interface Standing {
  gameId: string;
  mode: LobbyMode;
  result: MatchResult;
  count: number;
}
export interface MatchPlayer {
  seat: number;
  kind: "human" | "cpu";
  name: string;
  avatar?: AvatarRef;
  premium?: true;
  accountId?: string;
}

export interface RecentMatch {
  publicId: string;
  rated: boolean;
  gameId: string;
  mode: LobbyMode;
  result: MatchResult;
  endedAt: number;
  rating?: { delta: number } | { placement: number };
  opponents: (MatchPlayer & { mate?: true })[];
}
export interface MatchPage {
  matches: RecentMatch[];
  before: string | null;
}

export interface RatingPoint {
  gameId: string;
  rating: number;
  games: number;
}

export interface TournamentWins {
  gameId: string;
  wins: number;
}

export interface MypageData {
  createdAt: number | null;
  premiumUntil?: number | null;
  total: number;
  standings: Standing[];
  recent: MatchPage;
  recentFilter?: MatchFilter;
  ratings: RatingPoint[];
  trends: RatingPoint[];
  tournamentWins: TournamentWins[];
  tournaments: { gameId: string; count: number }[];
  knockouts: { gameId: string; games: number; knockouts: number; perfect: number }[];
}

/** 全員が同じ順位の局は引き分け（ADR 0212）。SQL では drawnMatch・drawnMatchAggregate。 */
export function allSameRank(ranks: readonly number[]): boolean {
  return ranks.every((rank) => rank === ranks[0]);
}

export function resultLabel(result: MatchResult) {
  return typeof result === "number" ? `${result}位` : outcomeLabels[result];
}

export function resultTone(result: MatchResult) {
  if (result === "win" || result === 1) return "first";
  if (result === 2) return "second";
  if (result === 3) return "third";
  return "rest";
}

export function rate(count: number, total: number) {
  if (total === 0) return "–";
  const thousandths = Math.round((count * 1000) / total);
  return (thousandths / 1000).toFixed(3).replace(/^0/, "");
}

function usesPlacements(seats: number, mode: LobbyMode) {
  return seats === 4 && mode === "singles";
}

/**
 * 結果の区分ごとの局数。4 人の個人戦の引き分け（全員が同じ順位）は、
 * 1 局でもあるときだけ 4 位のあとに足す（0 局の人の見た目を変えない）。
 */
export function resultBuckets(
  seats: number,
  mode: LobbyMode,
  count: (result: MatchResult) => number,
): { result: MatchResult; count: number }[] {
  const placements = usesPlacements(seats, mode);
  const results: MatchResult[] = placements ? [1, 2, 3, 4, "draw"] : ["win", "draw", "loss"];
  return results
    .map((result) => ({ result, count: count(result) }))
    .filter((bucket) => !placements || bucket.result !== "draw" || bucket.count > 0);
}

export function headlineRate(
  seats: number,
  mode: LobbyMode,
  rows: { result: MatchResult; count: number }[],
): { label: "1位率" | "勝率"; value: string } {
  const placements = usesPlacements(seats, mode);
  const winningResult = placements ? 1 : "win";
  let count = 0;
  let total = 0;
  for (const row of rows) {
    total += row.count;
    if (row.result === winningResult) count += row.count;
  }
  return { label: placements ? "1位率" : "勝率", value: rate(count, total) };
}

const japanTime = { timeZone: "Asia/Tokyo" } as const;
const year = new Intl.DateTimeFormat("ja-JP", { ...japanTime, year: "numeric" });
const month = new Intl.DateTimeFormat("ja-JP", { ...japanTime, year: "numeric", month: "long" });
const monthDay = new Intl.DateTimeFormat("ja-JP", { ...japanTime, month: "long", day: "numeric" });
const day = new Intl.DateTimeFormat("ja-JP", {
  ...japanTime,
  month: "long",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export function joinedMonth(createdAt: number) {
  return `${month.format(createdAt)}から`;
}

export function dateWithoutYear(timestamp: number) {
  return monthDay.format(timestamp).replace("月", " 月 ").replace("日", " 日");
}

export function endedDate(endedAt: number, now: number) {
  const prefix = year.format(endedAt) === year.format(now) ? "" : year.format(endedAt);
  return prefix + day.format(endedAt);
}
