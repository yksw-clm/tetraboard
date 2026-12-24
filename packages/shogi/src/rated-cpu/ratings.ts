// 段の基準の Elo（ADR 0219）。棋譜で使うので引退した段の ID も消さない。
export const ratedCpuRatings: Readonly<Record<string, number>> = {
  "shogi-rated-1-v1": 1300,
  "shogi-rated-2-v1": 1450,
  "shogi-rated-3-v1": 1600,
  "shogi-rated-4-v1": 1750,
  "shogi-rated-5-v1": 1900,
};
