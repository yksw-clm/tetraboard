import { seededRandom } from "@tetraboard/game-core";
import { expect, test } from "vitest";
import { ADVANTAGE_RANGE, assessReversi } from "../src/cpu/assess.ts";
import { reversi, type ReversiState } from "../src/index.ts";

const initial = reversi.initialState(reversi.defaultSettings, 2);
const started = reversi.apply(initial, { type: "started", at: 0, black: 0 });

function result(state: ReversiState): number {
  const stones = reversi.outcome(state)!.detail.stones;
  return stones[state.black!]! - stones[1 - state.black!]!;
}

test.each(["board_full", "all_passed"] as const)("%s の点は終局時の石の差", (reason) => {
  const board = Array.from({ length: 64 }, (_, index) =>
    index < 40 ? 1 : reason === "board_full" || index < 43 ? 0 : null,
  );
  const state = { ...started, board, black: 1, turn: null, end: { reason } };
  expect(assessReversi(state)).toEqual({ score: result(state), exact: true });
  expect(result(state)).toBe(reason === "board_full" ? 16 : 37);
});

test("開始前と投了・時間切れ・切断の終局には点を出さない", () => {
  expect(assessReversi(initial)).toBeNull();
  for (const forfeit of ["resigned", "timeout", "disconnected"] as const) {
    const state = reversi.apply(started, { type: "forfeited", at: 0, seat: 0, reason: forfeit });
    expect(assessReversi(state)).toBeNull();
  }
});

test("自動パスの前からでも、最後の一手を読み切る", () => {
  // 白は打てない。黒が A1 に打って B1 を返すと黒 63、白 0、H8 は空きのまま。
  const board = Array.from({ length: 64 }, (_, i) =>
    i === 0 || i === 63 ? null : i === 1 ? 1 : 0,
  );
  expect(assessReversi({ ...started, board, turn: 1 })).toEqual({ score: 63, exact: true });
  expect(assessReversi({ ...started, board, turn: 0, black: 1 })).toEqual({
    score: -63,
    exact: true,
  });
});

function play(seed: number): ReversiState[] {
  const random = seededRandom(seed);
  let state = started;
  const states = [state];
  while (state.turn !== null) {
    const seat = state.turn;
    const view = reversi.view(state, { kind: "seat", seat });
    const action = reversi.cpu!.choose(view, seat, 1, random);
    if (!action) throw new Error("CPU が着手できなかった");
    const decision = reversi.decide(state, seat, action, { now: 0, random });
    if (!decision.ok) throw new Error(decision.reason);
    state = decision.events.reduce(reversi.apply, state);
    states.push(state);
  }
  return states;
}

test.each([1, 2, 3])(
  "固定の棋譜（種 %s）で点の範囲・終局の結果・読み切りへの切り替えを確かめる",
  (seed) => {
    const states = play(seed);
    const points = states.map((state) => assessReversi(state)!);
    for (const { score } of points) expect(Math.abs(score)).toBeLessThanOrEqual(ADVANTAGE_RANGE);
    expect(points.at(-1)).toEqual({ score: result(states.at(-1)!), exact: true });

    const transition = points.findIndex(({ exact }) => exact);
    expect(transition).toBeGreaterThan(0);
    expect(transition).toBeLessThan(points.length - 1);
    // 3 局の切り替えでの最大は約 18 石。少し余裕を持って 20 石までとする。
    expect(Math.abs(points[transition]!.score - points[transition - 1]!.score)).toBeLessThanOrEqual(
      20,
    );

    const state = states[30]!;
    const point = points[30]!;
    expect(point.exact).toBe(false);
    expect(assessReversi(state)).toEqual(point);
    expect(assessReversi({ ...state, black: 1 })).toEqual({ ...point, score: -point.score });
  },
);
