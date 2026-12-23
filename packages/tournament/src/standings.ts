// 判断の理由は docs/adr/0172-tournaments.md にある。
export interface MatchEntry {
  readonly playerId: string;
  readonly rank: number;
  readonly units: number;
  readonly knockouts: number;
}

export interface TournamentStandingsRow extends Omit<MatchEntry, "knockouts"> {
  readonly knockouts: number | null;
  readonly excluded: number;
}

export interface PlayerTotals {
  readonly playerId: string;
  readonly units: number;
  readonly games: number;
  readonly rankSum: number;
  readonly knockouts: number;
  readonly places: readonly [number, number, number, number];
}

export interface RankingOptions {
  readonly knockouts: boolean;
}

export type Ranked<T> = T & { readonly rank: number | null };

function byPlayerId(a: PlayerTotals, b: PlayerTotals): number {
  return a.playerId < b.playerId ? -1 : a.playerId > b.playerId ? 1 : 0;
}

function isCount(value: number): boolean {
  return Number.isInteger(value) && value >= 0;
}

export function totals(entries: readonly MatchEntry[]): PlayerTotals[] {
  const players = new Map<string, PlayerTotals>();
  for (const { playerId, rank, units, knockouts } of entries) {
    if (!Number.isInteger(rank) || rank < 1 || rank > 4) {
      throw new RangeError("局内の順位は 1〜4 の整数にしてください。");
    }
    if (!isCount(units) || !isCount(knockouts)) {
      throw new RangeError("点の単位数と倒した数は 0 以上の整数にしてください。");
    }
    const prev = players.get(playerId);
    const places: [number, number, number, number] = prev ? [...prev.places] : [0, 0, 0, 0];
    places[rank - 1]!++;
    players.set(playerId, {
      playerId,
      units: (prev?.units ?? 0) + units,
      games: (prev?.games ?? 0) + 1,
      rankSum: (prev?.rankSum ?? 0) + rank,
      knockouts: (prev?.knockouts ?? 0) + knockouts,
      places,
    });
  }
  return [...players.values()].toSorted(byPlayerId);
}

function validate(row: PlayerTotals): void {
  const { units, games, rankSum, knockouts, places } = row;
  if (places.length !== 4 || ![units, games, rankSum, knockouts, ...places].every(isCount)) {
    throw new RangeError("集計値と各順位の局数はすべて 0 以上の整数にしてください。");
  }
}

function compare(a: PlayerTotals, b: PlayerTotals, options: RankingOptions): number {
  if ((a.games === 0) !== (b.games === 0)) return a.games === 0 ? 1 : -1;
  if (a.units !== b.units) return b.units - a.units;
  if (options.knockouts && a.knockouts !== b.knockouts) return b.knockouts - a.knockouts;

  // 交差の積が安全な整数の範囲を超えても、平均順位の差を失わないようにする。
  const left = BigInt(a.rankSum) * BigInt(b.games);
  const right = BigInt(b.rankSum) * BigInt(a.games);
  return left < right ? -1 : left > right ? 1 : 0;
}

export function compareTotals(a: PlayerTotals, b: PlayerTotals, options: RankingOptions): number {
  validate(a);
  validate(b);
  return compare(a, b, options);
}

export function rankPlayers<T extends PlayerTotals>(
  rows: readonly T[],
  options: RankingOptions,
): Ranked<T>[] {
  const seen = new Set<string>();
  for (const row of rows) {
    validate(row);
    if (seen.has(row.playerId)) throw new RangeError("プレイヤーの ID が重複しています。");
    seen.add(row.playerId);
  }

  const sorted = rows.toSorted((a, b) => compare(a, b, options) || byPlayerId(a, b));
  let rank = 0;
  return sorted.map((row, index) => {
    const previous = sorted[index - 1];
    if (!previous || compare(previous, row, options) !== 0) rank = index + 1;
    return { ...row, rank: row.games === 0 ? null : rank };
  });
}

export function winners<T extends { readonly rank: number | null }>(ranked: readonly T[]): T[] {
  return ranked.filter((row) => row.rank === 1);
}

export function tournamentStandings(
  rows: readonly TournamentStandingsRow[],
  options: RankingOptions,
) {
  return rankPlayers(
    totals(
      rows
        .filter((row) => !row.excluded)
        .map(({ knockouts, ...row }) => ({
          ...row,
          knockouts: knockouts ?? 0,
        })),
    ),
    options,
  );
}
