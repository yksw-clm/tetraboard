// 段の基準の μ（ADR 0216 の決定 1、5）。棋譜で使うので引退した段の ID も消さない（ADR 0217 の決定 3）。
export const ratedCpuRatings: Readonly<Record<string, number>> = {
  "four-reversi-rated-1-v1": 11.76,
  "four-reversi-rated-2-v1": 15.28,
  "four-reversi-rated-3-v1": 19.3,
  "four-reversi-rated-4-v1": 22.36,
  "four-reversi-rated-5-v1": 26.19,
  "four-reversi-rated-6-v1": 30.47,
  "four-reversi-rated-7-v1": 33.91,
};
