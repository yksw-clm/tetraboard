import { seededRandom } from "@tetraboard/game-core";
import { expect, test } from "vitest";
import { readWork } from "../src/engine/work.ts";
import { fourShogi } from "../src/index.ts";
import { initial } from "./cpu-helpers.ts";
import { fixture } from "./helpers.ts";

// `{ timeout: 15_000 }` のテストは CPU が探索する。CI でほかのパッケージと CPU を取り合うと、
// 既定の 5 秒を超えうる（ADR 0054）。重いテストはファイルを分け、Vitest がファイルごとに並べて走らせる。
const { choose, levels } = fourShogi.cpu!;

test(
  "根が仕事の上限を超える局面でも、全候補を読み、次の深さへ進まない",
  { timeout: 15_000 },
  () => {
    const state = {
      ...initial("singles", true),
      ...fixture({
        threePlayerAttackProhibited: true,
        attackRelations: (["south", "east"] as const).map((attacker) => ({
          attacker,
          target: "north",
          reasons: ["check"],
          targetPieceIds: [],
          pendingSides: ["west", "north"],
        })),
        hands: {
          south: { rook: 1, silver: 1, gold: 1, pawn: 1 },
          west: { rook: 1, silver: 1, gold: 1, pawn: 1 },
        },
      }),
    };
    const view = fourShogi.view(state, { kind: "seat", seat: 2 });
    expect(view.legalActions.length).toBeGreaterThan(200);
    choose(view, 2, 1, seededRandom(0));
    const rootWork = readWork();
    for (const [level, limit] of [
      [2, 150_000],
      [3, 400_000],
    ] as const) {
      expect(view.legalActions).toContainEqual(choose(view, 2, level, seededRandom(0)));
      const deeperWork = readWork() - rootWork;
      expect(deeperWork).toBeGreaterThanOrEqual(0);
      expect(deeperWork).toBeLessThanOrEqual(Math.max(0, limit - rootWork));
    }
    expect(rootWork).toBeGreaterThan(150_000);
    // 仕事の数は判定の部分の呼び出し回数で決まる。変わったら CI の外で強さと時間を測り直す（ADR 0013 の決定 9）。
    expect(rootWork).toBe(1_061_552);
  },
);

test("決めた局面で使う仕事の数は変わらない", { timeout: 15_000 }, () => {
  // 判定の部分を変えて数が動いたら、値を直すだけでなく、CI の外で強さと時間を測り直す（ADR 0013 の決定 9）。
  const view = fourShogi.view(initial("singles", true), { kind: "seat", seat: 2 });
  const used = levels.map((level) => {
    choose(view, 2, level, seededRandom(0));
    return readWork();
  });
  expect(used).toEqual([259, 2_383, 203_151]);
});
