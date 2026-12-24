// 段を選ぶための試しの候補（bench だけ）。公開の段にはしない。
import type { DeepSearchConfig } from "../src/cpu/deep.ts";
import type { MctsSearchConfig } from "../src/cpu/mcts.ts";
import { defaultDeepWeights } from "../src/cpu/fast/evaluate.ts";
import { ratedCandidates } from "../src/rated-cpu/index.ts";

const E = ratedCandidates.E;
const plain = { ...defaultDeepWeights, stable: 0, parity: 0 };
const M1 = ratedCandidates.M1;
export const experiments: Record<string, DeepSearchConfig | MctsSearchConfig> = {
  XP4: { ...E, strategy: "paranoid", depth: 4 },
  XP4w: { ...E, strategy: "paranoid", depth: 4, weights: plain },
  XB4: { ...E, depth: 4 },
  XB6: { ...E, depth: 6 },
  XP8: { ...E, strategy: "paranoid", depth: 8 },
  XPw: { ...E, strategy: "paranoid", weights: plain },
  XBw: { ...E, weights: plain },
  XM1e0: { ...M1, endgameEmpty: 0 },
  XM1s: { ...M1, rankRewards: [1, 0, 0, 0] },
  XM1u: { ...M1, playout: "uniform" },
  XM1c: { ...M1, exploration: 0.4 },
  XM2e0: { ...ratedCandidates.M2, endgameEmpty: 0 },
  XM30: { ...M1, iterations: 30, endgameEmpty: 0 },
  XM80: { ...M1, iterations: 80, endgameEmpty: 0 },
  XM120: { ...M1, iterations: 120, endgameEmpty: 0 },
  XM250: { ...M1, iterations: 250, endgameEmpty: 0 },
  XM600: { ...M1, iterations: 600, endgameEmpty: 0 },
  XM1500: { ...M1, iterations: 1_500, endgameEmpty: 0 },
  XM8e0: { ...M1, iterations: 8_000, work: 6_000_000, nodes: 120_000, endgameEmpty: 0 },
};
