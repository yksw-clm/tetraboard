import type { TimeControl } from "@tetraboard/game-core";
import { POINT_UNIT } from "@tetraboard/tournament";
import type { PlayerProfile } from "#lib/profile/players.ts";

export type StandingRow = {
  key: string;
  rank: number;
  player: PlayerProfile;
  units: number;
  games: number;
  firsts?: number;
  knockouts?: number;
  rankSum?: number;
  own?: boolean;
  previousWinner?: boolean;
};

export function clockLabel({ mainMs, byoyomiMs }: TimeControl): string {
  const main = `${mainMs / 60_000}分`;
  const byoyomi = `秒読み${byoyomiMs / 1000}秒`;
  if (byoyomiMs === 0) return `${main}・切れ負け`;
  return mainMs === 0 ? byoyomi : `${main}＋${byoyomi}`;
}

export const pointsLabel = (units: number) => String(Number((units / POINT_UNIT).toFixed(2)));
export const averageLabel = (rankSum: number, games: number) => `${(rankSum / games).toFixed(2)}位`;

/**
 * 点の下に出す、同じ点の人との順位を分けた値（ADR 0173 の決定 4）。撃破の数が組の中でほかの人と違えば撃破、
 * 撃破が同じ人と平均順位で分かれていれば平均順位を出す。全部同じなら出さない。
 */
export function tieNotes(rows: readonly StandingRow[], gameId: string): Map<string, string> {
  const notes = new Map<string, string>();
  for (const group of Map.groupBy(rows, (row) => row.units).values()) {
    for (const row of group) {
      const peers = group.filter((peer) => peer.key !== row.key);
      if (peers.length === 0) continue;
      const knockouts = gameId === "four-shogi" && row.knockouts !== undefined;
      if (knockouts && peers.every((peer) => peer.knockouts !== row.knockouts)) {
        notes.set(row.key, `撃破 ${row.knockouts}`);
        continue;
      }
      const rankSum = row.rankSum;
      if (rankSum === undefined) continue;
      const sameKnockouts = knockouts
        ? peers.filter((peer) => peer.knockouts === row.knockouts)
        : peers;
      if (
        sameKnockouts.some(
          (peer) => peer.rankSum !== undefined && peer.rankSum * row.games !== rankSum * peer.games,
        )
      ) {
        notes.set(row.key, `平均順位 ${averageLabel(rankSum, row.games)}`);
      }
    }
  }
  return notes;
}

const jst = { timeZone: "Asia/Tokyo" };
const yearFormat = new Intl.DateTimeFormat("ja-JP", { ...jst, year: "numeric" });
const dayFormat = new Intl.DateTimeFormat("ja-JP", {
  ...jst,
  month: "numeric",
  day: "numeric",
  weekday: "short",
});
const timeFormat = new Intl.DateTimeFormat("ja-JP", {
  ...jst,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export function dateLabel(time: number, now: number, legacy = false) {
  const year = yearFormat.format(time);
  const parts = Object.fromEntries(
    dayFormat.formatToParts(time).map(({ type, value }) => [type, value]),
  );
  return `${legacy || year !== yearFormat.format(now) ? year : ""}${parts.month}月${parts.day}日(${parts.weekday})`;
}

export const timeLabel = (time: number) => timeFormat.format(time);

export function countdown(startsAt: number, now: number) {
  const minutes = Math.ceil((startsAt - now) / 60_000);
  const hours = Math.floor((startsAt - now) / 3_600_000);
  if (hours < 1) return `あと ${minutes}分`;
  const days = Math.floor(hours / 24);
  if (days > 0 && hours % 24 === 0) return `あと ${days}日`;
  return `あと ${days > 0 ? `${days}日 ` : ""}${hours % 24}時間`;
}
