import { seededRandom } from "@tetraboard/game-core";
import { expect, test } from "vitest";
import { readWork } from "../src/engine/work.ts";
import { fourShogi } from "../src/index.ts";
import { heavyCpuPosition } from "./cpu-helpers.ts";

// `{ timeout: 15_000 }` のテストは CPU が探索する。CI でほかのパッケージと CPU を取り合うと、
// 既定の 5 秒を超えうる（ADR 0054）。重いテストはファイルを分け、Vitest がファイルごとに並べて走らせる。
const { choose } = fourShogi.cpu!;

test(
  "根が仕事の上限を超える局面でも、全候補を読み、次の深さへ進まない",
  { timeout: 15_000 },
  () => {
    const view = fourShogi.view(heavyCpuPosition(), { kind: "seat", seat: 2 });
    expect(view.legalActions.length).toBeGreaterThan(200);
    // Lv2 と Lv3 は全候補を読んだ直後に同じ上限判定を通る。
    // 根だけの仕事が変わったら、強さと時間を bench で測り直す（ADR 0013 の決定 9）。
    const rootWork = 1_061_552;
    for (const [level, limit] of [
      [2, 150_000],
      [3, 400_000],
    ] as const) {
      expect(view.legalActions).toContainEqual(choose(view, 2, level, seededRandom(0)));
      expect(readWork()).toBeGreaterThan(limit);
      expect(readWork()).toBe(rootWork);
    }
  },
);
