// 段の基準の μ。棋譜で使うので引退した段の ID も消さない（ADR 0217 の決定 3）。
export const ratedCpuRatings: Readonly<Record<string, number>> = {
  "four-reversi-rated-1-v1": 12.31,
  "four-reversi-rated-2-v1": 14.75,
  "four-reversi-rated-3-v1": 17.7,
  "four-reversi-rated-4-v1": 21.44,
  "four-reversi-rated-5-v1": 25.71,
  "four-reversi-rated-6-v1": 30.0,
  "four-reversi-rated-7-v1": 34.5,
};
