export const TOURNAMENT_DEPARTURE_INTERVAL_MS = 300_000;
export const ENTRY_CLOSES_AT: "last_departure" | "end" = "last_departure";

export function departureTimes(startsAt: number, endsAt: number): number[] {
  const times: number[] = [];
  for (
    let at = startsAt + TOURNAMENT_DEPARTURE_INTERVAL_MS;
    at < endsAt;
    at += TOURNAMENT_DEPARTURE_INTERVAL_MS
  )
    times.push(at);
  return times;
}

export function nextDepartureAt(startsAt: number, endsAt: number, now: number): number | null {
  const interval = TOURNAMENT_DEPARTURE_INTERVAL_MS;
  const at = startsAt + Math.max(1, Math.floor((now - startsAt) / interval) + 1) * interval;
  return at < endsAt ? at : null;
}

export function lastDepartureAt(startsAt: number, endsAt: number): number | null {
  const interval = TOURNAMENT_DEPARTURE_INTERVAL_MS;
  const count = Math.ceil((endsAt - startsAt) / interval) - 1;
  return count > 0 ? startsAt + count * interval : null;
}

export function entryClosesAt(
  startsAt: number,
  endsAt: number,
  policy: "last_departure" | "end" = ENTRY_CLOSES_AT,
): number {
  return policy === "last_departure" ? (lastDepartureAt(startsAt, endsAt) ?? endsAt) : endsAt;
}

export function entryClosesAtFromEnd(
  endsAt: number,
  policy: "last_departure" | "end" = ENTRY_CLOSES_AT,
): number {
  return policy === "last_departure" ? endsAt - TOURNAMENT_DEPARTURE_INTERVAL_MS : endsAt;
}

export interface TournamentCandidate {
  accountId: string;
  seq: number;
  mu: number;
  addressKey: string | null;
  previousGroup: string | null;
  previousHadCpu: boolean;
}

function groupScore(group: TournamentCandidate[]) {
  let repeated = 0;
  let sameAddress = 0;
  for (const [index, a] of group.entries()) {
    for (const b of group.slice(index + 1)) {
      if (a.previousGroup !== null && a.previousGroup === b.previousGroup) repeated++;
      if (a.addressKey !== null && a.addressKey === b.addressKey) sameAddress++;
    }
  }
  const mus = group.map(({ mu }) => mu);
  return [
    repeated,
    sameAddress,
    Math.max(...mus) - Math.min(...mus),
    group.reduce((sum, p) => sum + p.seq, 0),
  ];
}

function better(score: number[], best: number[]) {
  const difference = score.findIndex((value, index) => value !== best[index]);
  return difference !== -1 && score[difference]! < best[difference]!;
}

export function formTournamentGroups(
  candidates: readonly TournamentCandidate[],
  { departure }: { departure: boolean },
): { groups: { accountIds: string[]; cpuCount: number }[] } {
  const groups: { accountIds: string[]; cpuCount: number }[] = [];
  const cpuGroup = departure
    ? candidates
        .toSorted((a, b) => Number(a.previousHadCpu) - Number(b.previousHadCpu) || b.seq - a.seq)
        .slice(0, candidates.length % 4)
    : [];
  const cpuPlayers = new Set(cpuGroup);
  let remaining = candidates.filter((player) => !cpuPlayers.has(player));
  while (remaining.length >= 4) {
    const window = remaining.slice(0, 16);
    let best = window.slice(0, 4);
    let bestScore = groupScore(best);
    for (let i = 1; i < window.length - 2; i++) {
      for (let j = i + 1; j < window.length - 1; j++) {
        for (let k = j + 1; k < window.length; k++) {
          const group = [window[0]!, window[i]!, window[j]!, window[k]!];
          const score = groupScore(group);
          if (better(score, bestScore)) {
            best = group;
            bestScore = score;
          }
        }
      }
    }
    groups.push({ accountIds: best.map(({ accountId }) => accountId), cpuCount: 0 });
    remaining = remaining.filter((player) => !best.includes(player));
  }
  if (cpuGroup.length)
    groups.push({
      accountIds: cpuGroup.map(({ accountId }) => accountId),
      cpuCount: 4 - cpuGroup.length,
    });
  return { groups };
}

export function tournamentCpuMedian(mus: readonly number[]): number {
  const sorted = mus.toSorted((a, b) => a - b);
  return (
    (sorted[Math.floor((sorted.length - 1) / 2)]! + sorted[Math.floor(sorted.length / 2)]!) / 2
  );
}
