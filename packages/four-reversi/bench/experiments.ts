// 段を選ぶための試しの候補（bench だけ）。公開の段にはしない。
import type { DeepSearchConfig } from "../src/cpu/deep.ts";
import { defaultDeepWeights } from "../src/cpu/fast/evaluate.ts";
import { ratedCandidates } from "../src/rated-cpu/index.ts";

const E = ratedCandidates.E;
const plain = { ...defaultDeepWeights, stable: 0, parity: 0 };
export const experiments: Record<string, DeepSearchConfig> = {
  XP4: { ...E, strategy: "paranoid", depth: 4 },
  XP4w: { ...E, strategy: "paranoid", depth: 4, weights: plain },
  XB4: { ...E, depth: 4 },
  XB6: { ...E, depth: 6 },
  XP8: { ...E, strategy: "paranoid", depth: 8 },
  XPw: { ...E, strategy: "paranoid", weights: plain },
  XBw: { ...E, weights: plain },
};
