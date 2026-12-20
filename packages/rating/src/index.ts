import { rate } from "openskill";

export const placementGames = 5;

/** この局の前に数えた局数が 5 未満なら認定中。5 局目も認定中。 */
export function isPlacement(games: number): boolean {
  return games < placementGames;
}

export const eloPolicy = {
  initialRating: 1500,
  scale: 400,
  k: { human: { placement: 64, rated: 32 }, cpu: { placement: 48, rated: 16 } },
} as const;

export const skillPolicy = {
  mu: 25,
  sigma: 25 / 3,
  beta: 25 / 6,
  tau: 25 / 300,
  cpuSigma: 1,
  publicBase: 1500,
  publicScale: 50,
  maxChange: { fewerHumans: 24, fourHumans: 32 },
} as const;

export type EloEntrant =
  | { kind: "human"; rating: number; games: number }
  | { kind: "cpu"; rating: number };
export type SkillEntrant =
  | { kind: "human"; mu: number; sigma: number; games: number }
  | { kind: "cpu"; mu: number };
export type EloResult = { rating: number; games: number };
export type SkillResult = { mu: number; sigma: number; games: number };

/** 本人と相手の対局前のレートから期待得点を求める。 */
export function eloExpected(rating: number, opponent: number): number {
  return 1 / (1 + 10 ** ((opponent - rating) / eloPolicy.scale));
}

function validateGames(games: number): void {
  if (!Number.isInteger(games) || games < 0) {
    throw new Error("局数は 0 以上の整数でなければなりません");
  }
}

function rateEloSeat(
  entrant: EloEntrant,
  opponent: EloEntrant,
  rank: number,
  opponentRank: number,
): EloResult | null {
  if (entrant.kind === "cpu") return null;

  const score = rank < opponentRank ? 1 : rank === opponentRank ? 0.5 : 0;
  const k = eloPolicy.k[opponent.kind][isPlacement(entrant.games) ? "placement" : "rated"];
  const expected = eloExpected(entrant.rating, opponent.rating);
  return { rating: entrant.rating + k * (score - expected), games: entrant.games + 1 };
}

/** 2 人用。順位は席順で、1 が上。同順位は引分。CPU の結果は null。 */
export function rateElo(
  entrants: readonly [EloEntrant, EloEntrant],
  ranks: readonly [number, number],
): [EloResult | null, EloResult | null] {
  if (entrants.length !== 2) throw new Error("Elo の席数は 2 でなければなりません");

  const [firstRank, secondRank] = ranks;
  if (
    ranks.length !== 2 ||
    !(
      (firstRank === 1 && (secondRank === 1 || secondRank === 2)) ||
      (firstRank === 2 && secondRank === 1)
    )
  ) {
    throw new Error("Elo の順位は [1, 2]、[2, 1]、[1, 1] のいずれかでなければなりません");
  }

  for (const entrant of entrants) {
    if (!entrant || !Number.isFinite(entrant.rating)) {
      throw new Error("レートは有限数でなければなりません");
    }
    if (entrant.kind === "human") validateGames(entrant.games);
  }

  const [first, second] = entrants;
  if (first.kind === "cpu" && second.kind === "cpu") {
    throw new Error("人間の席が 1 つ以上必要です");
  }

  return [
    rateEloSeat(first, second, firstRank, secondRank),
    rateEloSeat(second, first, secondRank, firstRank),
  ];
}

/** 4 人用（Plackett–Luce）。順位は席順で、CPU の結果は null。 */
export function rateSkill(
  entrants: readonly SkillEntrant[],
  ranks: readonly number[],
): (SkillResult | null)[] {
  if (entrants.length !== 4 || ranks.length !== 4) {
    throw new Error("OpenSkill の席数と順位の数は 4 でなければなりません");
  }

  const sorted = ranks.toSorted((a, b) => a - b);
  if (sorted.some((rank, i) => rank !== i + 1 && (i === 0 || rank !== sorted[i - 1]))) {
    throw new Error("OpenSkill の順位は競技順位でなければなりません");
  }

  let humans = 0;
  for (const entrant of entrants) {
    if (!entrant || !Number.isFinite(entrant.mu)) {
      throw new Error("μ は有限数でなければなりません");
    }
    if (entrant.kind === "human") {
      validateGames(entrant.games);
      if (!Number.isFinite(entrant.sigma) || entrant.sigma <= 0) {
        throw new Error("σ は正の有限数でなければなりません");
      }
      humans += 1;
    }
  }
  if (humans === 0) throw new Error("人間の席が 1 つ以上必要です");

  const ratings = entrants.map((entrant) => ({
    mu: entrant.mu,
    sigma: entrant.kind === "human" ? entrant.sigma : skillPolicy.cpuSigma,
  }));
  const rated = rate(
    ratings.map((r) => [r]),
    {
      rank: [...ranks],
      beta: skillPolicy.beta,
      tau: skillPolicy.tau,
    },
  );
  const maxChange =
    humans === 4 ? skillPolicy.maxChange.fourHumans : skillPolicy.maxChange.fewerHumans;

  return entrants.map((entrant, i) => {
    if (entrant.kind === "cpu") return null;

    const result = rated[i]?.[0];
    if (!result) throw new Error("OpenSkill の計算結果に人間の席がありません");

    let { mu } = result;
    if (!isPlacement(entrant.games)) {
      const before = publicSkillRating(entrant.mu);
      const change = publicSkillRating(mu) - before;
      if (Math.abs(change) > maxChange) {
        const capped = before + Math.sign(change) * maxChange;
        mu = skillPolicy.mu + (capped - skillPolicy.publicBase) / skillPolicy.publicScale;
      }
    }
    return { mu, sigma: result.sigma, games: entrant.games + 1 };
  });
}

/** 表示用に Elo レートを整数に丸める。 */
export function publicEloRating(rating: number): number {
  return Math.round(rating);
}

/** 表示用に μ を公開レートに換算し、整数に丸める。 */
export function publicSkillRating(mu: number): number {
  return Math.round(skillPolicy.publicBase + skillPolicy.publicScale * (mu - skillPolicy.mu));
}
