import { seededRandom } from "@tetraboard/game-core";
import { expect, test } from "vitest";
import { readWork } from "../src/engine/work.ts";
import { sides } from "../src/engine/types.ts";
import { fourShogi, type FourShogiState } from "../src/index.ts";
import { initial } from "./cpu-helpers.ts";
import { fixture } from "./helpers.ts";

// `{ timeout: 15_000 }` のテストは CPU が探索する。CI でほかのパッケージと CPU を取り合うと、
// 既定の 5 秒を超えうる（ADR 0054）。重いテストはファイルを分け、Vitest がファイルごとに並べて走らせる。
const { choose } = fourShogi.cpu!;

// Lv3 だけが深さのある読み（味方を最大化する道を含む）に入る。モードと三人攻撃禁止ごとに一度は通す（ADR 0054）。
const settingsCases = [
  ["singles", true],
  ["singles", false],
  ["doubles", true],
  ["doubles", false],
] as const;

test.each(settingsCases)(
  "%s / 三人攻撃禁止 %s の初期局面では、読みを進めても上限を超えず、合法手を選ぶ",
  { timeout: 15_000 },
  (mode, restricted) => {
    const view = fourShogi.view(initial(mode, restricted), { kind: "seat", seat: 2 });
    choose(view, 2, 1, seededRandom(0));
    const rootWork = readWork();
    // シングルス・三人攻撃禁止ありの仕事が変わったら、強さと時間を bench で測り直す（ADR 0013）。
    const fixedWork = mode === "singles" && restricted ? [259, 2_383, 203_151] : null;
    expect(rootWork).toBeGreaterThanOrEqual(fixedWork?.[0] ?? 1);
    expect(rootWork).toBeLessThanOrEqual(fixedWork?.[0] ?? 150_000);
    for (const [level, limit] of [
      [2, 150_000],
      [3, 400_000],
    ] as const) {
      expect(view.legalActions).toContainEqual(choose(view, 2, level, seededRandom(0)));
      const used = readWork();
      const expected = fixedWork?.[level - 1];
      expect(used).toBeGreaterThanOrEqual(Math.max(rootWork + 1, expected ?? 0));
      expect(used).toBeLessThanOrEqual(Math.min(limit, expected ?? limit));
    }
  },
);

// 持ち駒の打ちで王手をかけられる局面。Lv3 だけが王手の手を延長して読む（ADR 0054）。
test.each(["singles", "doubles"] as const)(
  "%s で王手をかけられる局面でも、Lv3 は上限を超えずに合法手を選ぶ",
  { timeout: 15_000 },
  (mode) => {
    const state: FourShogiState = {
      ...initial(mode, false),
      ...fixture({
        mode,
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
    const view = fourShogi.view(state, { kind: "seat", seat: 0 });
    choose(view, 0, 1, seededRandom(0));
    const rootWork = readWork();
    expect(view.legalActions).toContainEqual(choose(view, 0, 3, seededRandom(0)));
    expect(readWork()).toBeGreaterThan(rootWork);
    expect(readWork()).toBeLessThanOrEqual(400_000);
  },
);
