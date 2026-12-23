import type { RatedCpuTier } from "@tetraboard/game-core";
import { placementGames, skillPolicy } from "@tetraboard/rating/public";

export type Candidate = {
  account_id: string;
  joined_at: number;
  disconnected_at: number | null;
  rating: number;
  sigma: number | null;
  games: number;
};

function nearest(first: Candidate, rest: Candidate[], width: number) {
  let best: Candidate[] = [];
  for (const other of rest) {
    const gap = Math.abs(first.rating - other.rating);
    if (gap > width || (best.length && gap === width)) continue;
    width = gap;
    best = [first, other];
  }
  return best;
}

function unstable(p: Candidate) {
  return p.games < 10 || (p.sigma ?? Infinity) > skillPolicy.beta;
}

function quartet(first: Candidate, rest: Candidate[], width: number) {
  const pool = [first, ...rest.slice(0, 15)];
  if (pool.some(unstable)) return pool.slice(0, 4);

  // 待ち順で調べるので、差が同じなら先に見つけた組を残す。
  let best: Candidate[] = [];
  for (const [i, a] of pool.entries()) {
    if (!i) continue;
    for (const [j, b] of pool.entries()) {
      if (j <= i) continue;
      for (const c of pool.slice(j + 1)) {
        const values = [first.rating, a.rating, b.rating, c.rating];
        const gap = Math.max(...values) - Math.min(...values);
        if (gap > width || (best.length && gap === width)) continue;
        width = gap;
        best = [first, a, b, c];
      }
    }
  }
  return best;
}

function fillQuartet(first: Candidate, rest: Candidate[]) {
  const pool = [first, ...rest];
  if (pool.some(unstable)) return pool.slice(0, 4);

  const group = [first];
  let min = first.rating;
  let max = first.rating;
  for (const other of pool.slice(1)) {
    const nextMin = Math.min(min, other.rating);
    const nextMax = Math.max(max, other.rating);
    if (nextMax - nextMin > 2 * skillPolicy.beta) continue;
    group.push(other);
    min = nextMin;
    max = nextMax;
    if (group.length === 4) break;
  }
  return group;
}

function medianRating(group: Candidate[]) {
  const ratings = group
    .filter((p) => p.games >= placementGames)
    .map((p) => p.rating)
    .toSorted((a, b) => a - b);
  const upper = ratings[Math.floor(ratings.length / 2)];
  if (upper === undefined) return skillPolicy.mu;
  return (upper + (ratings[Math.floor((ratings.length - 1) / 2)] ?? upper)) / 2;
}

function closestTier(tiers: readonly RatedCpuTier[], target: number) {
  return tiers.reduce((best, tier) => {
    const distance = Math.abs(tier.rating - target);
    const bestDistance = Math.abs(best.rating - target);
    return distance < bestDistance || (distance === bestDistance && tier.rating < best.rating)
      ? tier
      : best;
  });
}

export type Group = { accountIds: string[] } & (
  | { cpuCount: 0; tierId?: never }
  | { cpuCount: number; tierId: string }
);

/** ADR 0125 決定 5、0156 決定 2・3。1 ゲームの waiting の行を通し番号順に受け取る。 */
export function pairPlayers(
  rows: readonly Candidate[],
  seats: 2 | 4,
  now: number,
  tiers: readonly RatedCpuTier[],
  fillAfterMs: number,
) {
  let candidates = rows.filter((p) => p.disconnected_at === null);
  const groups: Group[] = [];
  const unmatched: Candidate[] = [];
  let widenAt: number | null = null;
  while (candidates.length >= seats) {
    const first = candidates.shift();
    if (!first) break;
    const elapsed = now - first.joined_at;
    const group =
      seats === 2
        ? nearest(first, candidates, elapsed < 5000 ? 100 : elapsed < 10000 ? 200 : 300)
        : quartet(first, candidates, elapsed < 10000 ? skillPolicy.beta : 2 * skillPolicy.beta);
    if (group.length) {
      groups.push({ accountIds: group.map((p) => p.account_id), cpuCount: 0 });
      candidates = candidates.filter((p) => !group.includes(p));
    } else {
      unmatched.push(first);
      if (elapsed < 10000) {
        const at = first.joined_at + (seats === 2 && elapsed < 5000 ? 5000 : 10000);
        widenAt = Math.min(widenAt ?? Infinity, at);
      }
    }
  }
  let fillAt: number | null = null;
  if (tiers.length) {
    candidates = unmatched.concat(candidates);
    for (const [index, first] of candidates.entries()) {
      const at = first.joined_at + fillAfterMs;
      if (at > now) {
        fillAt = Math.min(fillAt ?? Infinity, at);
        continue;
      }
      const group =
        seats === 2 ? [first] : fillQuartet(first, candidates.slice(index + 1, index + 16));
      const accountIds = group.map((p) => p.account_id);
      const cpuCount = seats - group.length;
      const target = seats === 2 ? first.rating : medianRating(group);
      groups.push(
        cpuCount
          ? { accountIds, cpuCount, tierId: closestTier(tiers, target).id }
          : { accountIds, cpuCount: 0 },
      );
      for (const other of group.slice(1)) {
        candidates.splice(candidates.indexOf(other), 1);
      }
    }
  }
  return { groups, widenAt, fillAt };
}
