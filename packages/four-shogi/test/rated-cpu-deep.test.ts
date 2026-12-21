import { seededRandom } from "@tetraboard/game-core";
import { expect, test } from "vitest";
import { chooseDeepWithWork } from "../src/cpu/deep.ts";
import { fourShogi } from "../src/index.ts";
import { chooseRatedCandidate, ratedCandidates } from "../src/rated-cpu/index.ts";
import { heavyCpuPosition, initial } from "./cpu-helpers.ts";
import { fixture } from "./fixture.ts";

// 上限まで読むケースは、CI で CPU を取り合う場合に備えて 15 秒まで許す（ADR 0054）。

const viewer = { kind: "seat", seat: 2 } as const;

const tiers = [
  {
    tier: "E",
    initial: {
      action: { type: "move", from: { x: 5, y: 7 }, to: { x: 5, y: 6 }, promote: false },
      work: 392_682,
      completedDepth: 7,
    },
    heavy: { work: 1_350_000, completedDepth: 6 },
    extensionWork: 819,
  },
  {
    tier: "F",
    initial: {
      action: { type: "move", from: { x: 4, y: 6 }, to: { x: 4, y: 5 }, promote: false },
      work: 2_150_000,
      completedDepth: 6,
    },
    heavy: { work: 2_150_000, completedDepth: 6 },
    extensionWork: 1_354,
  },
] as const;

test.each(tiers)(
  "段 $tier の初期局面の着手と仕事が再現する",
  { timeout: 15_000 },
  ({ tier, initial: expected }) => {
    const config = ratedCandidates[tier];
    const view = fourShogi.view(initial("singles", true), viewer);
    const actual = chooseDeepWithWork(view, 2, config, seededRandom(0));
    expect(actual).toEqual(expected);
    expect(chooseRatedCandidate(view, 2, tier, seededRandom(0))).toEqual(actual.action);
    expect(view.legalActions).toContainEqual(actual.action);
    expect(actual.work).toBeLessThanOrEqual(config.work);
  },
);

test.each(tiers)(
  "段 $tier は合法手 304 件の局面でも上限以内で指す",
  { timeout: 15_000 },
  ({ tier, heavy }) => {
    const config = ratedCandidates[tier];
    const view = fourShogi.view(heavyCpuPosition(), viewer);
    expect(view.legalActions).toHaveLength(304);
    const result = chooseDeepWithWork(view, 2, config, seededRandom(0));
    expect(result).toEqual({
      action: { type: "drop", piece: "rook", to: { x: 1, y: 8 } },
      ...heavy,
    });
    expect(view.legalActions).toContainEqual(result.action);
    expect(result.work).toBeLessThanOrEqual(config.work);
  },
);

test.each(tiers)("段 $tier は王手の応手まで延長して読む", ({ tier, extensionWork }) => {
  const config = { ...ratedCandidates[tier], depth: 3 };
  const state = {
    ...initial("singles", true),
    ...fixture({
      threePlayerAttackProhibited: true,
      pieces: [{ side: "west", kind: "rook", at: "C3" }],
    }),
  };
  const view = fourShogi.view(state, viewer);
  const extended = chooseDeepWithWork(view, 2, config, seededRandom(0));
  const normal = chooseDeepWithWork(view, 2, { ...config, extensions: 0 }, seededRandom(0));
  expect(view.legalActions).toContainEqual(extended.action);
  expect(extended.completedDepth).toBe(3);
  expect(extended.work).toBe(extensionWork);
  expect(extended.work).not.toBe(normal.work);
  expect(extended.work).toBeLessThanOrEqual(config.work);
});

test.each(tiers)("段 $tier は単独 1 位が確定する手を選ぶ", ({ tier }) => {
  const state = {
    ...initial("singles", true),
    ...fixture({
      threePlayerAttackProhibited: true,
      kings: { north: "E1" },
      pieces: [
        { side: "south", kind: "rook", at: "I5" },
        { side: "south", kind: "gold", at: "I7" },
        { side: "south", kind: "gold", at: "H8" },
      ],
      eliminations: (["west", "north"] as const).map((side, index) => ({
        side,
        rank: 4 - index,
        group: index + 1,
        reason: "resigned",
      })),
    }),
  };
  const random = seededRandom(0);
  const view = fourShogi.view(state, viewer);
  const action = chooseRatedCandidate(view, 2, tier, random);
  expect(view.legalActions).toContainEqual(action);
  const decision = fourShogi.decide(state, 2, action!, { now: 0, random });
  if (!decision.ok) throw new Error(decision.reason);
  const result = decision.events.reduce(fourShogi.apply, state).result;
  expect(result).toMatchObject({ mode: "singles", reason: "last_player" });
  if (result?.mode !== "singles") throw new Error("シングルスの結果がない");
  expect(result.standings.filter(({ rank }) => rank === 1)).toEqual([{ side: "south", rank: 1 }]);
});

test("公開の段 5 は F の読みで指す", () => {
  const tier = fourShogi.ratedCpu!.tiers.find(({ id }) => id === "four-shogi-rated-5-v1");
  expect(tier).toEqual({ id: "four-shogi-rated-5-v1", rating: 25.24 });
  const state = {
    ...initial("singles", true),
    ...fixture({
      threePlayerAttackProhibited: true,
      pieces: [{ side: "west", kind: "rook", at: "C3" }],
    }),
  };
  const view = fourShogi.view(state, viewer);
  const config = ratedCandidates.F;
  expect(fourShogi.ratedCpu!.choose(view, 2, tier!.id, seededRandom(0))).toEqual(
    chooseDeepWithWork(view, 2, config, seededRandom(0)).action,
  );
});

test("段 E と F の評価の重みを固定する", () => {
  expect(ratedCandidates.E.weights).toEqual({
    handRook: 990,
    handGold: 572,
    handSilver: 495,
    handPawn: 110,
    pawnProgress: 6,
    mobility: 3,
    kingExchangeCost: 5000,
    guardedLoss: 0.45,
    unguardedLoss: 0.7,
    secondThreat: 0.65,
    thirdThreat: 0.45,
    fourthThreat: 0.35,
    ownTurnRisk: 0.18,
    totalRisk: 0.6,
    worstRisk: 0.4,
    check: 320,
    threatenedEscape: 32,
    defendedEscape: 8,
    trappedKing: 65,
    elimination: 4000,
    meanOpponent: 0.6,
    strongestOpponent: 0.4,
  });
  expect(ratedCandidates.F.weights).toEqual({
    ...ratedCandidates.E.weights,
    threatenedEscape: 48,
    trappedKing: 110,
    unguardedLoss: 0.9,
  });
});

test.each([
  ["singles", false],
  ["doubles", false],
  ["doubles", true],
] as const)("段 E と F が深く読む (%s / 三人攻撃禁止 %s)", (mode, restricted) => {
  const view = fourShogi.view(initial(mode, restricted), viewer);
  for (const { tier } of tiers) {
    const config = { ...ratedCandidates[tier], depth: 3 };
    const { action, work, completedDepth } = chooseDeepWithWork(view, 2, config, seededRandom(0));
    expect(view.legalActions).toContainEqual(action);
    expect(completedDepth).toBe(3);
    expect(work).toBeLessThanOrEqual(config.work);
  }
});
