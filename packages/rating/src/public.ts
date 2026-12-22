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

/** 表示用に Elo レートを整数に丸める。 */
export function publicEloRating(rating: number): number {
  return Math.round(rating);
}

/** 表示用に μ を公開レートに換算し、整数に丸める。 */
export function publicSkillRating(mu: number): number {
  return Math.round(skillPolicy.publicBase + skillPolicy.publicScale * (mu - skillPolicy.mu));
}
