import { seededRandom } from "@tetraboard/game-core";
import { expect, test } from "vitest";
import { chooseDeepWithWork } from "../src/cpu/deep.ts";
import { createDeepScratch } from "../src/cpu/fast/evaluate.ts";
import { sides } from "../src/engine/types.ts";
import { fourShogi } from "../src/index.ts";
import { chooseRatedCandidate, ratedCandidates } from "../src/rated-cpu/index.ts";
import { ratedCpuNames } from "../src/rated-cpu/names.ts";
import { heavyCpuPosition, initial } from "./cpu-helpers.ts";
import { fixture } from "./fixture.ts";

// 上限まで読むケースは、CI で CPU を取り合う場合に備えて 15 秒まで許す（ADR 0054）。

const viewer = { kind: "seat", seat: 2 } as const;

const tiers = [
  { tier: "E", extensionWork: 819 },
  { tier: "F", extensionWork: 1_354 },
] as const;

const published = [
  {
    tier: "F",
    initial: {
      action: { type: "move", from: { x: 3, y: 7 }, to: { x: 3, y: 6 }, promote: false },
      work: 200_000,
      completedDepth: 5,
    },
  },
  {
    tier: "G",
    initial: {
      action: { type: "move", from: { x: 5, y: 7 }, to: { x: 5, y: 6 }, promote: false },
      work: 200_000,
      completedDepth: 5,
    },
  },
] as const;

// 初期局面の固定値は、段の設定のまま仕事だけを絞って確かめる。探索、評価、重みのどこが変わっても
// 値が動く。段の本来の仕事の上限まで読むことは、次の 304 手の局面のテストで確かめる。
const initialWork = 200_000;

// 数の配列を fill(0) で戻すと、評価のたびに配列の形が変わり、workerd の V8 で最適化の作り直しが
// 続いた（ADR 0165）。時間は機械で揺れるので、作業領域の型で後戻りを防ぐ。
test("深い読みの評価の作業領域は、どれも型付き配列にする", () => {
  const scratch = createDeepScratch();
  expect(Object.values(scratch).every((area) => ArrayBuffer.isView(area))).toBe(true);
  expect(Object.keys(scratch).toSorted()).toEqual(["assets", "costs", "order", "worst"]);
});

test.each(published)(
  "段 $tier の初期局面の着手と仕事が再現する",
  { timeout: 15_000 },
  ({ tier, initial: expected }) => {
    const config = { ...ratedCandidates[tier], work: initialWork };
    const view = fourShogi.view(initial("singles", true), viewer);
    const actual = chooseDeepWithWork(view, 2, config, seededRandom(0));
    expect(actual).toEqual(expected);
    expect(view.legalActions).toContainEqual(actual.action);
    expect(actual.work).toBeLessThanOrEqual(config.work);
  },
);

// 上限まで読む重い局面は F で確かめる（ADR 0054）。
test("段 F は合法手 304 件の局面でも上限以内で指す", { timeout: 15_000 }, () => {
  const config = ratedCandidates.F;
  const view = fourShogi.view(heavyCpuPosition(), viewer);
  expect(view.legalActions).toHaveLength(304);
  const result = chooseDeepWithWork(view, 2, config, seededRandom(0));
  expect(result).toEqual({
    action: { type: "drop", piece: "rook", to: { x: 1, y: 8 } },
    work: 2_150_000,
    completedDepth: 6,
  });
  expect(view.legalActions).toContainEqual(result.action);
  expect(result.work).toBeLessThanOrEqual(config.work);
});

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

function winningPosition() {
  return {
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
        reason: "resigned" as const,
      })),
    }),
  };
}

test.each(tiers)("段 $tier は単独 1 位が確定する手を選ぶ", ({ tier }) => {
  const state = winningPosition();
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

test.each([
  { number: 5, candidate: "F", rating: 25.24, name: "カコイ" },
  { number: 6, candidate: "G", rating: 27.27, name: "テンゲン" },
] as const)(
  "公開の段 $number は $candidate の読みで指す",
  ({ number, candidate, rating, name }) => {
    const id = `four-shogi-rated-${number}-v1`;
    expect(fourShogi.ratedCpu!.tiers).toContainEqual({ id, rating });
    expect(ratedCpuNames[id]).toBe(name);
    const state = winningPosition();
    const view = fourShogi.view(state, viewer);
    const action = fourShogi.ratedCpu!.choose(view, 2, id, seededRandom(0));
    expect(action).toEqual(chooseRatedCandidate(view, 2, candidate, seededRandom(0)));
    expect(action).toEqual(
      chooseDeepWithWork(view, 2, ratedCandidates[candidate], seededRandom(0)).action,
    );
  },
);

test("速い進め方が選んだ手が view の合法手になければ、合法な候補に戻る", () => {
  const config = { ...ratedCandidates.F, depth: 3, work: 200_000 };
  const view = fourShogi.view(initial("singles", true), viewer);
  const normal = chooseDeepWithWork(view, 2, config, seededRandom(0));
  expect(normal.mismatch).toBeUndefined();
  // 規則が断る手を探索が選んだ場面を、view の合法手から選ぶ手を除いて作る。
  const narrowed = {
    ...view,
    legalActions: view.legalActions.filter(
      (action) => JSON.stringify(action) !== JSON.stringify(normal.action),
    ),
  };
  const fallback = chooseDeepWithWork(narrowed, 2, config, seededRandom(0));
  expect(fallback.mismatch).toBe(true);
  expect(narrowed.legalActions).toContainEqual(fallback.action);
});

test("合法な候補が残らなければ、段 D の読みで指して記録する", () => {
  const state = winningPosition();
  const view = fourShogi.view(state, viewer);
  const winning = chooseRatedCandidate(view, 2, "F", seededRandom(0));
  // 即勝ちの手だけを候補に返す局面で、その手を合法手から除く。
  const narrowed = {
    ...view,
    legalActions: view.legalActions.filter(
      (action) => JSON.stringify(action) !== JSON.stringify(winning),
    ),
  };
  const errors: unknown[][] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => errors.push(args);
  try {
    const deep = chooseDeepWithWork(narrowed, 2, ratedCandidates.F, seededRandom(0));
    expect(deep).toMatchObject({ action: null, mismatch: true });
    // D は判定の関数の上で読むので、本当の局面では規則どおりの手になる。ここでは view だけを
    // 狭めているので、D が同じ局面を読んで選ぶ手と一致することだけを確かめる。
    const action = chooseRatedCandidate(narrowed, 2, "F", seededRandom(0));
    expect(action).toEqual(chooseRatedCandidate(narrowed, 2, "D", seededRandom(0)));
  } finally {
    console.error = original;
  }
  expect(errors).toHaveLength(1);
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
] as const)("段 E・F・G が深く読む (%s / 三人攻撃禁止 %s)", (mode, restricted) => {
  const view = fourShogi.view(initial(mode, restricted), viewer);
  for (const tier of ["E", "F", "G"] as const) {
    const config = { ...ratedCandidates[tier], depth: 3 };
    const { action, work, completedDepth } = chooseDeepWithWork(view, 2, config, seededRandom(0));
    expect(view.legalActions).toContainEqual(action);
    expect(completedDepth).toBe(3);
    expect(work).toBeLessThanOrEqual(config.work);
  }
});

test("段 G は王手された局面で合法手を返す", () => {
  const state = {
    ...initial("singles", true),
    ...fixture({
      threePlayerAttackProhibited: true,
      kings: { south: "E9" },
      pieces: [{ side: "west", kind: "rook", at: "E1" }],
      hands: { south: { gold: 1 } },
    }),
  };
  const view = fourShogi.view(state, viewer);
  const choice = chooseDeepWithWork(view, 2, { ...ratedCandidates.G, depth: 3 }, seededRandom(0));
  expect(view.legalActions).toContainEqual(choice.action);
});

test("段 G は三人攻撃禁止で手が絞られる局面で合法手を返す", () => {
  const state = {
    ...initial("singles", true),
    ...fixture({
      threePlayerAttackProhibited: true,
      pieces: [
        { side: "south", kind: "pawn", at: "D5" },
        { side: "west", kind: "gold", at: "D3" },
      ],
      attackRelations: (["east", "north"] as const).map((attacker) => ({
        attacker,
        target: "west",
        reasons: ["check"],
        targetPieceIds: [],
        pendingSides: sides.filter((side) => side !== attacker),
      })),
    }),
  };
  const view = fourShogi.view(state, viewer);
  expect(view.forbiddenActions.length).toBeGreaterThan(0);
  const choice = chooseDeepWithWork(view, 2, { ...ratedCandidates.G, depth: 3 }, seededRandom(0));
  expect(view.legalActions).toContainEqual(choice.action);
});
