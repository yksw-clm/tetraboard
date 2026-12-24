// 段を選ぶための試しの候補（bench だけ）。公開の段にはしない。
import type { MctsSearchConfig } from "../src/cpu/mcts.ts";

const M1 = {
  shape: "mcts",
  iterations: 4_000,
  work: 3_000_000,
  nodes: 64_000,
  exploration: 0.7,
  rankRewards: [1, 0.6, 0.3, 0],
  playout: "weighted",
  playoutTemperature: 20,
} as const satisfies MctsSearchConfig;

export const experiments: Record<string, MctsSearchConfig> = {
  XM1e0: M1,
  XM1s: { ...M1, rankRewards: [1, 0, 0, 0] },
  XM1u: { ...M1, playout: "uniform" },
  XM1c: { ...M1, exploration: 0.4 },
  XM2e0: { ...M1, iterations: 12_000, work: 6_600_000, nodes: 160_000 },
  XM30: { ...M1, iterations: 30 },
  XM80: { ...M1, iterations: 80 },
  XM120: { ...M1, iterations: 120 },
  XM250: { ...M1, iterations: 250 },
  XM600: { ...M1, iterations: 600 },
  XM1500: { ...M1, iterations: 1_500 },
  XM8e0: { ...M1, iterations: 8_000, work: 6_000_000, nodes: 120_000 },
};
