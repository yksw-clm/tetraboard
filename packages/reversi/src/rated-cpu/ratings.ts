// 仮の値。強さを測って決める（TODO(TB-131)）。
// リバーシのレート戦の入口（ratedOpenGames）を開くまでは使われない。
export const ratedCpuRatings: Readonly<Record<string, number>> = {
  "reversi-rated-1-v1": 1297,
  "reversi-rated-2-v1": 1490,
  "reversi-rated-3-v1": 1748,
  "reversi-rated-4-v1": 2109,
  "reversi-rated-5-v1": 2385,
  "reversi-rated-6-v1": 2650,
  "reversi-rated-7-v1": 3003,
};
