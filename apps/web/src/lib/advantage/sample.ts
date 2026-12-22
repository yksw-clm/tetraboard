import type { Advantage } from "./protocol";

// 棋譜とは無関係の、開始局面と 60 手分の見本。
const scores = [
  0, 2, -2, 2, 4, 2, 5, 7, 4, 6, 9, 7, 11, 5, 4, 0, -4, -2, -5, -9, -7, -13, -11, -7, -9, -15, -19,
  -15, -9, -7, 2, 4, 9, 13, 7, 17, 19, 13, 9, 6, -2, -7, -11, -17, -15, -9, -13, -6, -4, 6, 13, 11,
  18, 15, 20, 18, 20, 20, 20, 20, 20,
];

export const samplePoints: readonly (Advantage | null)[] = scores.map((score, step) => ({
  score,
  exact: step >= 56,
}));
export const sampleStep = 47;
