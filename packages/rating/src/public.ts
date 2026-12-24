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

/** 表示用に Elo レートを整数に丸める。 */
export function publicEloRating(rating: number): number {
  return Math.round(rating);
}

/** 表示用に μ を公開レートに換算し、整数に丸める。 */
export function publicSkillRating(mu: number): number {
  return Math.round(skillPolicy.publicBase + skillPolicy.publicScale * (mu - skillPolicy.mu));
}

export const placementGames = 5;

/** この局の前に数えた局数が 5 未満なら認定中。5 局目も認定中。 */
export function isPlacement(games: number): boolean {
  return games < placementGames;
}

/**
 * レート戦を開いたゲーム（ADR 0122 の決定 1）。レートの表示、ランキング、その入口、
 * レート戦の入口と待ち行列が、この一覧を見る。
 */
export const ratedOpenGames: readonly string[] = ["four-shogi", "four-reversi", "shogi"];

export function isRatedOpen(gameId: string): boolean {
  return ratedOpenGames.includes(gameId);
}

/** レートの方式。ゲームの定義の `rating`（`none` を除く）と同じ値。 */
export type RatingSystem = "elo" | "skill";

export function publicRating(system: RatingSystem, raw: number): number {
  return system === "elo" ? publicEloRating(raw) : publicSkillRating(raw);
}

/** 公開レートが value 以上になる最小の内部値。 */
export function minRawForPublic(system: RatingSystem, value: number): number {
  const cutoff = Math.ceil(value) - 0.5;
  if (system === "elo") return cutoff;

  const { mu, publicBase, publicScale } = skillPolicy;
  const raw = mu + (cutoff - publicBase) / publicScale;
  if (!Number.isFinite(raw)) return raw;
  // 換算と逆算の丸め誤差をまたぐ範囲で、表示の切り替わる最初の浮動小数点数を探す。
  const margin = Math.max(1, Math.abs(raw)) * 1e-12;
  let lower = raw - margin;
  let upper = raw + margin;
  for (;;) {
    const middle = lower + (upper - lower) / 2;
    if (middle === lower || middle === upper) return upper;
    if (publicSkillRating(middle) >= value) upper = middle;
    else lower = middle;
  }
}

const singles = { mode: "singles", timeControl: { mainMs: 0, byoyomiMs: 30_000 } } as const;
const fiveMinutes = { timeControl: { mainMs: 300_000, byoyomiMs: 0 } } as const;
const pair = { seats: 2, fillAfterMs: 15_000 } as const;
const four = { seats: 4, fillAfterMs: 20_000 } as const;

/** ADR 0125 決定 2。組んだときの設定は組の記録とルームに残るので、版は持たない。 */
export const ratedQueueSettings = {
  shogi: { ...pair, settings: { timeControl: { mainMs: 600_000, byoyomiMs: 0 } } },
  reversi: { ...pair, settings: fiveMinutes },
  gomoku: { ...pair, settings: { ...fiveMinutes, forbiddenRules: true } },
  "four-shogi": { ...four, settings: { ...singles, threePlayerAttackProhibited: true } },
  "four-reversi": { ...four, settings: singles },
  "four-gomoku": { ...four, settings: singles },
} as const;
