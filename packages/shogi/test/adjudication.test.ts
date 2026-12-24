import { assert, expect, test } from "vitest";
import {
  canProposeImpasse,
  declareEnteringKing,
  declarationStatus,
  setDrawProposal,
} from "../src/engine/adjudication.ts";
import { applyAction } from "../src/engine/game.ts";
import type { Cell, ShogiAction, ShogiState } from "../src/engine/types.ts";
import { positionKey, recordPosition } from "../src/engine/repetition.ts";
import { fromEngine } from "../src/action.ts";
import { shogi } from "../src/index.ts";
import { entering, position } from "./fixtures.ts";
const move = (fx: number, fy: number, x: number, y: number): ShogiAction => ({
  type: "movePiece",
  from: { x: fx, y: fy },
  to: { x, y },
  promote: false,
});
function play(state: ShogiState, action: ShogiAction): ShogiState {
  if (state.status !== "playing") throw new Error("finished");
  const r = applyAction(state, state.turn, action);
  if (!r.ok) throw new Error(r.reason);
  return r.state;
}
function cycle(start: ShogiState, actions: readonly ShogiAction[]): ShogiState {
  let s = recordPosition({ ...start, repetitions: {} });
  for (let n = 0; n < 3; n++) for (const a of actions) s = play(s, a);
  return s;
}
test("通常の反復は4回目で引き分け、駒のIDと提案は同一局面に影響しない", () => {
  const start = position();
  const board = start.board.map((row) =>
    row.map((piece) => (piece === null ? null : { ...piece, id: piece.id + 10 })),
  );
  expect(positionKey({ ...start, board, drawProposals: ["north"] })).toBe(positionKey(start));
  const s = cycle(start, [move(4, 8, 5, 8), move(4, 0, 5, 0), move(5, 8, 4, 8), move(5, 0, 4, 0)]);
  expect(s.result).toEqual({ winner: null, reason: "repetition" });
  expect(s.moveNumber).toBe(12);
});
test("王手中と王手解除後の両方の起点で、連続王手した側だけが敗北", () => {
  const rook: NonNullable<Cell> = { id: 3, side: "south", kind: "rook", promoted: false };
  const checked = {
    ...position([[4, 2, rook]]),
    status: "playing" as const,
    turn: "north" as const,
    result: null,
  };
  expect(
    cycle(checked, [move(4, 0, 5, 0), move(4, 2, 5, 2), move(5, 0, 4, 0), move(5, 2, 4, 2)]).result,
  ).toEqual({ winner: "north", reason: "perpetual_check" });
  const free = position([[5, 2, rook]]);
  expect(
    cycle(free, [move(5, 2, 4, 2), move(4, 0, 5, 0), move(4, 2, 5, 2), move(5, 0, 4, 0)]).result,
  ).toEqual({ winner: "north", reason: "perpetual_check" });
});
test("公開状態は4回目の手と、指す側から見た千日手の結果を返す", () => {
  const rook = { id: 3, side: "south", kind: "rook", promoted: false } as const;
  const started = shogi.apply(shogi.initialState(shogi.defaultSettings, 2), {
    type: "started",
    at: 0,
    sides: ["south", "north"],
  });
  const normal = [move(4, 8, 5, 8), move(4, 0, 5, 0), move(5, 8, 4, 8), move(5, 0, 4, 0)];
  const checks = [move(5, 2, 4, 2), move(4, 0, 5, 0), move(4, 2, 5, 2), move(5, 0, 4, 0)];
  const cases = [
    { start: position(), actions: normal, outcome: "draw" },
    { start: position([[5, 2, rook]]), actions: checks, outcome: "win" },
    {
      start: {
        ...position([[4, 2, rook]]),
        status: "playing" as const,
        turn: "north" as const,
        result: null,
      },
      actions: [...checks.slice(1), checks[0]!],
      outcome: "loss",
    },
  ];
  for (const { start, actions, outcome } of cases) {
    const initial = recordPosition({ ...start, repetitions: {} });
    const before = [...actions, ...actions, ...actions.slice(0, -1)].reduce(play, initial);
    const audience = { kind: "spectator" } as const;
    expect(shogi.view({ ...started, ...initial }, audience).repetitionActions).toEqual([]);
    const view = shogi.view({ ...started, ...before }, audience);
    expect(view.repetitionActions).toEqual([{ action: fromEngine(actions.at(-1)!), outcome }]);
    expect(view).not.toHaveProperty("repetitions");
  }
});
test("両者とも連続王手なら4回目の出現で普通の千日手（引分）にする", () => {
  const nonChecks = { south: 5, north: 7 };
  const state = { ...position(), nonChecks };
  const key = positionKey(state);
  const settled = recordPosition({
    ...state,
    repetitions: { [key]: { count: 3, nonChecks: { ...nonChecks } } },
  });
  expect(settled.repetitions[key]).toEqual({ count: 4, nonChecks });
  expect(settled.result).toEqual({ winner: null, reason: "repetition" });
  expect(settled.eliminations).toEqual([]);
});
test("入玉宣言は23/24/30/31点、9/10枚、499/500手の境界で裁定", () => {
  for (const [points, expected] of [
    [23, "invalid_declaration"],
    [24, "declaration"],
    [30, "declaration"],
    [31, "declaration"],
  ] as const) {
    const r = declareEnteringKing(entering(10, points), "south");
    assert(r.ok);
    expect(r.state.result).toEqual({
      winner: points < 24 ? "north" : points >= 31 ? "south" : null,
      reason: expected,
    });
  }
  expect(declarationStatus(entering(9, 31), "south").eligible).toBe(false);
  expect(declarationStatus({ ...entering(), moveNumber: 499 }, "south").eligible).toBe(true);
  expect(declarationStatus({ ...entering(), moveNumber: 500 }, "south").eligible).toBe(false);
  expect(declareEnteringKing(entering(), "north")).toEqual({ ok: false, reason: "not_your_turn" });
});
test("宣言の点数に自陣の駒を含めず、成駒の点数は元駒と同じ", () => {
  const s = entering(10, 24),
    board = s.board.map((r) => [...r]);
  board[7]![0] = { id: 50, side: "south", kind: "rook", promoted: true };
  expect(declarationStatus({ ...s, board }, "south").points).toBe(24);
  board[2]![0] = { id: 50, side: "south", kind: "rook", promoted: true };
  board[7]![0] = null;
  expect(declarationStatus({ ...s, board }, "south").points).toBe(29);
});
test("持将棋は入玉・王手なしの局面だけ、手番外の同意と23/24点、着手で解除", () => {
  expect(canProposeImpasse(position())).toBe(false);
  expect(setDrawProposal(position(), "south", true)).toEqual({
    ok: false,
    reason: "impasse_unavailable",
  });
  const checked = entering();
  const board = checked.board.map((row) => [...row]);
  board[2]![4] = { id: 50, side: "north", kind: "rook", promoted: false };
  expect(canProposeImpasse({ ...checked, board })).toBe(false);
  for (const points of [23, 24]) {
    const s = entering(10, points),
      snapshot = JSON.stringify(s),
      first = setDrawProposal(s, "north", true);
    assert(first.ok);
    expect(JSON.stringify(s)).toBe(snapshot);
    expect(first.state.moveNumber).toBe(0);
    expect(first.state.turn).toBe("south");
    const second = setDrawProposal(first.state, "south", true);
    assert(second.ok);
    expect(second.state.result).toEqual({
      winner: points === 23 ? "north" : null,
      reason: "impasse",
    });
    const moved = play(first.state, move(8, 0, 8, 1));
    expect(moved.drawProposals).toEqual([]);
  }
});
test("500手で引き分け、王手がある間は延期し、解除した501手で終局", () => {
  expect(play({ ...position(), moveNumber: 499 }, move(4, 8, 5, 8)).result).toEqual({
    winner: null,
    reason: "move_limit",
  });
  const s = {
    ...position([[5, 2, { id: 3, side: "south", kind: "rook", promoted: false }]]),
    moveNumber: 499,
  };
  const checked = play(s, move(5, 2, 4, 2));
  expect(checked.status).toBe("playing");
  expect(play(checked, move(4, 0, 5, 0)).result).toEqual({ winner: null, reason: "move_limit" });
});
