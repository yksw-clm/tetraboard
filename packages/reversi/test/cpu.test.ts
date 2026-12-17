import { describe, expect, test } from "vitest";
import { reversi } from "../src/index.ts";
import { applyAll, ctx, started } from "./helpers.ts";

const choose = reversi.cpu!.choose;

describe("CPU", () => {
  test("選べるレベルは弱い順に 1 と 2", () => {
    expect(reversi.cpu?.levels).toEqual([1, 2]);
  });

  test("レベル 1 は打てるマスから乱数で選ぶ", () => {
    const view = reversi.view(started(), { kind: "seat", seat: 0 });
    expect(choose(view, 0, 1, () => 0)).toEqual({ type: "place", x: 3, y: 2 });
    expect(choose(view, 0, 1, () => 0.999)).toEqual({ type: "place", x: 4, y: 5 });
  });

  test("レベル 2 は乱数を使わず、同じ局面ではいつも同じ手を選ぶ", () => {
    const view = reversi.view(started(), { kind: "seat", seat: 0 });
    expect(choose(view, 0, 2, () => 0)).toEqual(choose(view, 0, 2, () => 0.9));
  });

  test("手番でなければ選ばない", () => {
    const view = reversi.view(started(), { kind: "seat", seat: 1 });
    expect(choose(view, 1, 1, () => 0)).toBeNull();
  });

  test.each([1, 2] as const)("レベル %i どうしで、断られる手を選ばずに終局まで打てる", (level) => {
    let state = started();
    let now = 0;
    while (state.turn !== null) {
      const seat = state.turn;
      const action = choose(reversi.view(state, { kind: "seat", seat }), seat, level, () => 0.4);
      expect(action).not.toBeNull();
      const decision = reversi.decide(state, seat, action!, ctx((now += 1_000)));
      if (!decision.ok) throw new Error(`断られた: ${decision.reason}`);
      state = applyAll(state, decision.events);
    }
    const stones = reversi.outcome(state)!.detail.stones;
    expect((stones[0] ?? 0) + (stones[1] ?? 0)).toBe(4 + state.moveCount);
  });
});
