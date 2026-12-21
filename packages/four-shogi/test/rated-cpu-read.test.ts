import { seededRandom } from "@tetraboard/game-core";
import { expect, test } from "vitest";
import { chooseWithConfig } from "../src/cpu/choose.ts";
import { isInCheck } from "../src/engine/board.ts";
import { sides } from "../src/engine/types.ts";
import { readWork } from "../src/engine/work.ts";
import { fourShogi, type FourShogiView } from "../src/index.ts";
import { ratedCandidates, type RatedCandidate } from "../src/rated-cpu/index.ts";
import { heavyCpuPosition, initial } from "./cpu-helpers.ts";
import { fixture } from "./helpers.ts";

// `{ timeout: 15_000 }` のテストは CPU が探索する。CI でほかのパッケージと CPU を取り合うと、
// 既定の 5 秒を超えうる（ADR 0054）。重いテストはファイルを分け、Vitest がファイルごとに並べて走らせる。
const { choose, tiers } = fourShogi.ratedCpu!;
const context = () => ({ now: 0, random: seededRandom(0) });
const viewer = (seat: number) => ({ kind: "seat" as const, seat });
const candidates = ["A", "B", "C", "D"] as const;

function select(view: FourShogiView, seat: number, candidate: RatedCandidate) {
  const index = candidates.indexOf(candidate);
  return choose(view, seat, tiers[index]!.id, seededRandom(0));
}

// 値が動いたら、強さと時間を bench で測り直す（ADR 0064 の決定 3）。
test.each([
  ["C", 5, 2383],
  ["D", 3, 203151],
] as const)("%s の初期局面の着手と仕事が変わらない", { timeout: 15_000 }, (candidate, x, work) => {
  const view = fourShogi.view(initial("singles", true), viewer(2));
  const action = select(view, 2, candidate);
  expect(action).toEqual({ type: "move", from: { x, y: 7 }, to: { x, y: 6 }, promote: false });
  expect(view.legalActions).toContainEqual(action);
  expect(readWork()).toBe(work);
  expect(readWork()).toBeLessThanOrEqual(ratedCandidates[candidate].work);
  expect(readWork()).toBeGreaterThan(259);
});

test.each([
  ["singles", false],
  ["doubles", true],
  ["doubles", false],
] as const)(
  "%s / 三人攻撃禁止 %s でも段 D が深く読んで合法手を選ぶ",
  { timeout: 15_000 },
  (mode, restricted) => {
    const view = fourShogi.view(initial(mode, restricted), viewer(2));
    select(view, 2, "A");
    const root = readWork();
    expect(view.legalActions).toContainEqual(select(view, 2, "D"));
    expect(readWork()).toBeGreaterThan(root);
    expect(readWork()).toBeLessThanOrEqual(ratedCandidates.D.work);
  },
);

test.each(["A", "C", "D"] as const)(
  "%s は合法手が 304 ある局面で根を読み切る",
  { timeout: 15_000 },
  (candidate) => {
    const view = fourShogi.view(heavyCpuPosition(), viewer(2));
    expect(view.legalActions).toHaveLength(304);
    expect(view.legalActions).toContainEqual(select(view, 2, candidate));
    // 根だけで上限を超えるので、根の後の仕事は 0 になる。
    expect(readWork()).toBe(1_061_552);
  },
);

test.each(["C", "D"] as const)(
  "%s は打ちで王手をかけられる局面で合法手を選ぶ",
  { timeout: 15_000 },
  (candidate) => {
    const state = {
      ...initial("singles", true),
      ...fixture({
        threePlayerAttackProhibited: true,
        pieces: [
          { side: "south", kind: "rook", at: "E7" },
          { side: "south", kind: "gold", at: "B8" },
          { side: "east", kind: "rook", at: "E1" },
          { side: "north", kind: "silver", at: "H2" },
          { side: "west", kind: "silver", at: "B2" },
        ],
        hands: { south: { gold: 1, pawn: 1 }, east: { gold: 1 }, west: { pawn: 1 } },
      }),
      sides,
    };
    const view = fourShogi.view(state, viewer(0));
    const hasCheckingDrop = view.legalActions.some((action) => {
      if (action.type !== "drop") return false;
      const result = fourShogi.decide(state, 0, action, context());
      if (!result.ok) throw new Error(result.reason);
      const after = result.events.reduce(fourShogi.apply, state);
      return sides.some((side) => side !== "south" && isInCheck(after, side));
    });
    expect(hasCheckingDrop).toBe(true);
    expect(view.legalActions).toContainEqual(select(view, 0, candidate));
    const work = readWork();
    const config = ratedCandidates[candidate];
    expect(work).toBeLessThanOrEqual(config.work);
    select(view, 0, "A");
    expect(work).toBeGreaterThan(readWork());
    chooseWithConfig(view, 0, { ...config, extendCheck: false }, seededRandom(0));
    expect(work !== readWork()).toBe(config.extendCheck);
  },
);
