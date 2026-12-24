import { ratedCpuProblems, seededRandom } from "@tetraboard/game-core";
import { assert, expect, test } from "vitest";
import { reversi } from "../src/index.ts";
import { engineTierIds, ratedCpu } from "../src/rated-cpu/index.ts";
import { ratedCpuNames } from "../src/rated-cpu/names.ts";
import { ratedCpuRatings } from "../src/rated-cpu/ratings.ts";
import { applyAll, ctx, started } from "./helpers.ts";

const viewOf = (state: ReturnType<typeof started>) => reversi.view(state, { kind: "spectator" });

const positions = new Map<number, ReturnType<typeof started>>();
let state = started();
while (state.turn !== null) {
  positions.set(state.moveCount, state);
  const square = viewOf(state).legalMoves[0];
  assert(square);
  const decision = reversi.decide(state, state.turn, { type: "place", ...square }, ctx(0));
  assert(decision.ok);
  state = applyAll(state, decision.events);
}
const finished = viewOf(state);
const initial = viewOf(positions.get(0)!);
const random = () => seededRandom(9);

test("7 段の ID は順番どおりで、名前と基準の値がある", () => {
  expect(ratedCpuProblems({ ...reversi, ratedCpu })).toEqual([]);
  expect(ratedCpu.tiers.map(({ id }) => id)).toEqual(
    Array.from({ length: 7 }, (_, index) => `reversi-rated-${index + 1}-v1`),
  );
  for (const { id, rating } of ratedCpu.tiers) {
    expect(ratedCpuNames[id]).toBeTruthy();
    expect(Number.isFinite(rating)).toBe(true);
    expect(rating).toBe(ratedCpuRatings[id]);
  }
});

test.each([...engineTierIds, "reversi-rated-8-v1", "toString"])(
  "ルーム内で選べない段 %s は例外になる",
  (id) => {
    expect(() => ratedCpu.choose(initial, 0, id, seededRandom(9))).toThrow(id);
  },
);

test.each([
  ["reversi-rated-1-v1", { x: 5, y: 5 }],
  ["reversi-rated-2-v1", { x: 1, y: 4 }],
  ["reversi-rated-3-v1", { x: 1, y: 4 }],
])("%s は合法手を選び、同じ種で手が決まる", (id, expected) => {
  expect(positions.get(18)!.turn).toBe(positions.get(17)!.turn);
  expect(viewOf(positions.get(58)!).board.filter((cell) => cell === null)).toHaveLength(2);

  for (const count of [0, 18, 20, 58, 59]) {
    const position = positions.get(count)!;
    assert(position.turn !== null);
    const view = viewOf(position);
    const action = ratedCpu.choose(view, position.turn, id, random());
    assert(action);
    expect(view.legalMoves).toContainEqual({ x: action.x, y: action.y });
    expect(ratedCpu.choose(view, position.turn, id, random())).toEqual(action);
  }

  const middle = positions.get(20)!;
  assert(middle.turn !== null);
  expect(ratedCpu.choose(viewOf(middle), middle.turn, id, random())).toEqual({
    type: "place",
    ...expected,
  });

  const waiting = viewOf(reversi.initialState(reversi.defaultSettings, 2));
  expect(ratedCpu.choose(waiting, 0, id, random())).toBeNull();
  expect(ratedCpu.choose(initial, 1, id, random())).toBeNull();
  expect(ratedCpu.choose(finished, 0, id, random())).toBeNull();

  const last = positions.get(59)!;
  assert(last.turn !== null);
  const lastView = viewOf(last);
  expect(lastView.legalMoves).toEqual([{ x: 7, y: 7 }]);
  expect(ratedCpu.choose(lastView, last.turn, id, random())).toEqual({ type: "place", x: 7, y: 7 });
});
