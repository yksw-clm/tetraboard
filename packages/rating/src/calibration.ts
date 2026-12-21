import { eloPolicy, skillPolicy } from "./index.ts";

export type CalibrationSeat = { readonly name: string; readonly rank: number };
export type CalibrationGame = readonly CalibrationSeat[];

export type CalibrationOptions = {
  /** 固定する段とレート。 */
  readonly anchors?: Readonly<Record<string, number>>;
  /** anchors を省くと、この段を初期値に固定する。 */
  readonly anchor?: string;
  readonly bootstrapSamples?: number;
  readonly seed?: number;
};

type Estimate = {
  readonly confidence95: readonly [number, number] | null;
  readonly atLimit: boolean;
  readonly bootstrapAtLimit: number;
};

type Stage = {
  remaining: number[];
  winners: number[];
  // Elo の引分では 2 人に 0.5 ずつを与える。
  share: number;
};
type WeightedStage = Stage & { count: number };

// 全勝など有限の最尤値がない標本でも区間を出すため、対数強度の探索範囲に端を置く。
const logStrengthLimit = 12;

function maximize(
  stages: readonly WeightedStage[],
  anchors: readonly (number | undefined)[],
): number[] {
  let values = anchors.map((value) => value ?? 0);
  let extrapolated = values;
  const upper = Math.max(0, ...values) + logStrengthLimit;
  const lower = Math.min(0, ...values) - logStrengthLimit;
  // 各段の log-sum-exp のヘッセ行列のノルムを、席数と重みで上から抑える。
  const curvature = stages.reduce(
    (sum, { remaining, count, winners, share }) =>
      sum + (remaining.length * count * winners.length * share) / 2,
    0,
  );
  if (!curvature) return values;
  const gradient = values.map(() => 0);
  for (let iteration = 0; iteration < 2000; iteration++) {
    gradient.fill(0);
    for (const { remaining, winners, count, share } of stages) {
      const largest = Math.max(...remaining.map((index) => extrapolated[index]!));
      const weights = remaining.map((index) => Math.exp(extrapolated[index]! - largest));
      const total = weights.reduce((sum, weight) => sum + weight, 0);
      for (const index of winners) gradient[index]! += count * share;
      for (const [seat, index] of remaining.entries()) {
        gradient[index]! -= (count * winners.length * share * weights[seat]!) / total;
      }
    }
    const next = values.map(
      (value, index) =>
        anchors[index] ??
        Math.max(lower, Math.min(upper, extrapolated[index]! + gradient[index]! / curvature)),
    );
    const movement = next.map((value, index) => value - values[index]!);
    values = next;
    if (movement.every((delta) => Math.abs(delta) < 1e-9)) break;
    const momentum = iteration / (iteration + 3);
    extrapolated = next.map((value, index) =>
      Math.max(lower, Math.min(upper, value + momentum * movement[index]!)),
    );
  }
  return values;
}

function fit(
  games: readonly CalibrationGame[],
  options: CalibrationOptions,
  seats: number,
  scale: number,
  initial: number,
) {
  const { bootstrapSamples = 200, seed = 1 } = options;
  if (
    !Number.isSafeInteger(bootstrapSamples) ||
    bootstrapSamples < 0 ||
    !Number.isSafeInteger(seed)
  )
    throw new Error("再標本化の回数と種には整数が必要です");
  if (!games.length) throw new Error("対局がありません");
  const names = [...new Set(games.flatMap((game) => game.map(({ name }) => name)))].toSorted();
  const fixed = options.anchors ?? (options.anchor ? { [options.anchor]: initial } : {});
  const entries = Object.entries(fixed);
  if (
    !entries.length ||
    entries.some(([name, value]) => !names.includes(name) || !Number.isFinite(value))
  )
    throw new Error("観測した段のうち 1 つ以上に有限の基準値が必要です");
  const origin = entries[0]![1];
  const anchors = names.map((name) =>
    Object.hasOwn(fixed, name) ? (fixed[name]! - origin) / scale : undefined,
  );
  const ids = new Map(names.map((name, index) => [name, index]));
  const groups = new Map<string, Stage>();
  const rounds = games.map((game) => {
    const ordered = game.toSorted((a, b) => a.rank - b.rank || ids.get(a.name)! - ids.get(b.name)!);
    if (
      game.length !== seats ||
      ordered.some(({ rank }, index) => rank !== index + 1 && rank !== ordered[index - 1]?.rank)
    )
      throw new Error("対局の席数か順位が正しくありません");
    const keys: string[] = [];
    for (let start = 0; start < seats;) {
      let end = start + 1;
      while (end < seats && ordered[end]!.rank === ordered[start]!.rank) end++;
      if (end === seats && seats !== 2) break;
      // Breslow 近似を使う。同順位の組は全員が同じ候補集合から選ばれたとみなし、
      // 分母を組の大きさだけ繰り返す。最後の組には後ろに残る相手がいない。
      const remaining = ordered
        .slice(start)
        .map(({ name }) => ids.get(name)!)
        .toSorted((a, b) => a - b);
      const winners = ordered.slice(start, end).map(({ name }) => ids.get(name)!);
      const share = seats === 2 && end - start === 2 ? 0.5 : 1;
      const key = `${remaining}:${winners}`;
      if (!groups.has(key)) groups.set(key, { remaining, winners, share });
      keys.push(key);
      if (seats === 2) break;
      start = end;
    }
    return keys;
  });

  function estimate(sample: readonly string[][]) {
    const counts = new Map<string, number>();
    for (const round of sample)
      for (const key of round) counts.set(key, (counts.get(key) ?? 0) + 1);
    return maximize(
      [...counts].map(([key, count]) => ({ ...groups.get(key)!, count })),
      anchors,
    );
  }

  const values = estimate(rounds);
  // 32 ビットの種から、復元抽出する卓を決める。
  let state = seed >>> 0;
  const samples = Array.from({ length: bootstrapSamples }, () =>
    estimate(
      rounds.map(() => {
        state = (Math.imul(1664525, state) + 1013904223) >>> 0;
        return rounds[Math.floor((state / 2 ** 32) * rounds.length)]!;
      }),
    ),
  );
  const lowest = Math.min(0, ...anchors.map((value) => value ?? 0)) - logStrengthLimit;
  const highest = Math.max(0, ...anchors.map((value) => value ?? 0)) + logStrengthLimit;
  const atLimit = (value: number) => value === lowest || value === highest;
  return names.map((name, index) => {
    const convert = (value: number) =>
      Object.hasOwn(fixed, name) ? fixed[name]! : origin + value * scale;
    const sorted = samples.map((sample) => sample[index]!).toSorted((a, b) => a - b);
    const quantile = (p: number) => {
      const position = p * (sorted.length - 1);
      const left = Math.floor(position);
      return convert(
        sorted[left]! + (position - left) * (sorted[Math.ceil(position)]! - sorted[left]!),
      );
    };
    return {
      name,
      rating: convert(values[index]!),
      confidence95: sorted.length ? ([quantile(0.025), quantile(0.975)] as const) : null,
      atLimit: atLimit(values[index]!),
      bootstrapAtLimit: sorted.filter(atLimit).length,
    };
  });
}

/** 四人卓の順位に Plackett–Luce を当てはめる。 */
export function fitSkillTiers(
  games: readonly CalibrationGame[],
  options: CalibrationOptions,
): (Estimate & { name: string; mu: number })[] {
  const c = Math.sqrt(4 * (skillPolicy.cpuSigma ** 2 + skillPolicy.beta ** 2));
  return fit(games, options, 4, c, skillPolicy.mu).map(({ rating, ...tier }) => ({
    ...tier,
    mu: rating,
  }));
}

/** 二人卓の得点に Bradley–Terry を当てはめる。 */
export function fitEloTiers(
  games: readonly CalibrationGame[],
  options: CalibrationOptions,
): (Estimate & { name: string; rating: number })[] {
  return fit(games, options, 2, eloPolicy.scale / Math.log(10), eloPolicy.initialRating);
}
