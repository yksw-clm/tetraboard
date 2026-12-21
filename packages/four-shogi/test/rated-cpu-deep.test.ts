import { seededRandom } from "@tetraboard/game-core";
import { expect, test } from "vitest";
import { chooseDeepWithWork } from "../src/cpu/deep.ts";
import { fourShogi } from "../src/index.ts";
import { chooseRatedCandidate, ratedCandidates } from "../src/rated-cpu/index.ts";
import { heavyCpuPosition, initial } from "./cpu-helpers.ts";
import { fixture } from "./fixture.ts";

// 上限まで読むケースは、CI で CPU を取り合う場合に備えて 15 秒まで許す（ADR 0054）。
const config = ratedCandidates.E;
const viewer = { kind: "seat", seat: 2 } as const;

test("段 E の初期局面の着手と仕事が再現する", { timeout: 15_000 }, () => {
  const view = fourShogi.view(initial("singles", true), viewer);
  const expected = {
    action: { type: "move", from: { x: 5, y: 7 }, to: { x: 5, y: 6 }, promote: false },
    work: 850_000,
  };
  expect(chooseDeepWithWork(view, 2, config, seededRandom(0))).toEqual(expected);
  expect(chooseRatedCandidate(view, 2, "E", seededRandom(0))).toEqual(expected.action);
  expect(view.legalActions).toContainEqual(expected.action);
  expect(expected.work).toBeLessThanOrEqual(config.work);
});

test("段 E は合法手 304 件の局面でも上限以内で指す", { timeout: 15_000 }, () => {
  const view = fourShogi.view(heavyCpuPosition(), viewer);
  expect(view.legalActions).toHaveLength(304);
  const { action, work } = chooseDeepWithWork(view, 2, config, seededRandom(0));
  expect(view.legalActions).toContainEqual(action);
  expect(work).toBeLessThanOrEqual(config.work);
});

test("段 E は王手の応手まで延長して読む", { timeout: 15_000 }, () => {
  const state = {
    ...initial("singles", true),
    ...fixture({
      threePlayerAttackProhibited: true,
      // 最初の二手に駒取りはなく、西の飛車による王手だけが延長を起こす。
      pieces: [{ side: "west", kind: "rook", at: "C3" }],
    }),
  };
  const view = fourShogi.view(state, viewer);
  const { action, work } = chooseDeepWithWork(view, 2, config, seededRandom(0));
  expect(view.legalActions).toContainEqual(action);
  expect(work).toBeLessThanOrEqual(config.work);
  const extended = chooseDeepWithWork(view, 2, { ...config, depth: 2 }, seededRandom(0));
  const normal = chooseDeepWithWork(
    view,
    2,
    { ...config, depth: 2, extensions: 0 },
    seededRandom(0),
  );
  expect(extended.work).toBeGreaterThan(normal.work);
  expect(extended.work).toBeLessThan(config.work);
});

test("段 E は単独 1 位が確定する手を選ぶ", () => {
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
  const action = chooseRatedCandidate(view, 2, "E", random);
  expect(view.legalActions).toContainEqual(action);
  const decision = fourShogi.decide(state, 2, action!, { now: 0, random });
  if (!decision.ok) throw new Error(decision.reason);
  const result = decision.events.reduce(fourShogi.apply, state).result;
  expect(result).toMatchObject({ mode: "singles", reason: "last_player" });
  if (result?.mode !== "singles") throw new Error("シングルスの結果がない");
  expect(result.standings.filter(({ rank }) => rank === 1)).toEqual([{ side: "south", rank: 1 }]);
});
