import { ratedCpu as cpu } from "@tetraboard/four-reversi/rated-cpu";
import { seededRandom } from "@tetraboard/game-core";
import { expect, test } from "vitest";
import { chooseGuardedMcts, ratedCandidates } from "../src/rated-cpu/index.ts";
import { readWork } from "../src/work.ts";
import { expected, positions } from "./rated-cpu-fixtures.ts";

// `{ timeout: 15_000 }` のテストは CPU が探索する。手元では 1 秒ほどでも、CI でほかのパッケージと
// CPU を取り合うと既定の 5 秒を超えうる（ADR 0054）。重いテストはファイルを分け、Vitest が
// ファイルごとに並べて走らせる。

test.each(expected)(
  "$id は決まった局面と種で手と仕事が決まる",
  { timeout: 15_000 },
  ({ id, candidate, initial, middle }) => {
    const config = ratedCandidates[candidate];
    const actual = positions.slice(0, 2).map(({ view, seat }) => {
      const action = cpu.choose(view, seat, id, seededRandom(9));
      if (config.shape === "mcts") {
        const choice = chooseGuardedMcts(view, seat, config, candidate, seededRandom(9));
        return [action, choice.work, choice.iterations, choice.nodes];
      }
      return [action, readWork()];
    });
    expect(actual).toEqual([initial, middle]);
    for (const { view, seat } of positions.slice(0, 2))
      expect(cpu.choose(view, seat, id, seededRandom(9))).toEqual(
        view.moveCount === 0 ? initial[0] : middle[0],
      );
  },
);

test.each(["M6", "M7"] as const)(
  "候補 %s は終盤も試行し、上限を守る",
  { timeout: 15_000 },
  (candidate) => {
    const { view, seat } = positions[2]!;
    const config = ratedCandidates[candidate];
    const choice = chooseGuardedMcts(view, seat, config, candidate, seededRandom(9));
    expect(choice.iterations).toBe(config.iterations);
    expect(choice.work).toBeLessThanOrEqual(config.work);
    expect(choice.nodes).toBeLessThanOrEqual(config.nodes);
  },
);
