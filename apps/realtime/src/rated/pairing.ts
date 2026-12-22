import { skillPolicy } from "@tetraboard/rating/public";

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

function quartet(first: Candidate, rest: Candidate[], width: number) {
  const pool = [first, ...rest.slice(0, 15)];
  if (pool.some((p) => p.games < 10 || (p.sigma ?? Infinity) > skillPolicy.beta))
    return pool.slice(0, 4);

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

/** ADR 0125 決定 5。1 ゲームの waiting の行を通し番号順に受け取る。 */
export function pairPlayers(rows: readonly Candidate[], seats: 2 | 4, now: number) {
  let candidates = rows.filter((p) => p.disconnected_at === null);
  const groups: string[][] = [];
  let widenAt: number | null = null;
  const fillAt: number | null = null;
  while (candidates.length >= seats) {
    const first = candidates.shift();
    if (!first) break;
    const elapsed = now - first.joined_at;
    const group =
      seats === 2
        ? nearest(first, candidates, elapsed < 5000 ? 100 : elapsed < 10000 ? 200 : 300)
        : quartet(first, candidates, elapsed < 10000 ? skillPolicy.beta : 2 * skillPolicy.beta);
    if (group.length) {
      groups.push(group.map((p) => p.account_id));
      candidates = candidates.filter((p) => !group.includes(p));
    } else if (elapsed < 10000) {
      const at = first.joined_at + (seats === 2 && elapsed < 5000 ? 5000 : 10000);
      widenAt = Math.min(widenAt ?? Infinity, at);
    }
  }
  return { groups, widenAt, fillAt };
}
