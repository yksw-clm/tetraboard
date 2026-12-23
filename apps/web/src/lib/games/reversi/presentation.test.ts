import { resultText } from "../shared/result-text";
import { reversi } from "@tetraboard/reversi";
import { expect, test } from "vitest";
import { describeStep, describeResult, orderSeats, isAutomaticEvent } from "./presentation";

test("未着席の開始前は席 0、観戦時は黒、自分がいれば自分を手前に置く", () => {
  expect(orderSeats(null, null)).toEqual([0, 1]);
  expect(orderSeats(null, 1)).toEqual([1, 0]);
  expect(orderSeats(1, null)).toEqual([1, 0]);
  expect(orderSeats(1, 0)).toEqual([0, 1]);
  expect(orderSeats(0, 1)).toEqual([1, 0]);
});

test.each([
  ["board_full", "board_full_stones", "盤が埋まりました。"],
  ["all_passed", "all_passed_stones", "2 人とも置けなくなりました。"],
])("石の数で決まる結果と同数の引き分けを表示する (%s)", (reason, cause, message) => {
  const result = describeResult({
    placements: [
      { seat: 0, rank: 1 },
      { seat: 1, rank: 1 },
    ],
    detail: { reason, stones: [30, 30], eliminations: [] },
  });
  const text = message + "石の数が同じで引き分けです。";
  expect(result.summary).toEqual({ kind: "neutral", text });
  expect(resultText(result.summary, () => undefined, null)).toBe(text);
  const decisive = describeResult({
    placements: [
      { seat: 0, rank: 2 },
      { seat: 1, rank: 1 },
    ],
    detail: { reason, stones: [28, 32], eliminations: [] },
  });
  expect(decisive.summary).toEqual({
    kind: "win",
    cause,
    winner: { seat: 1 },
    fallback: message + "石の多いほうの勝ちです。",
  });
  expect(decisive.draw).toBe(false);
  expect(result.stats).toEqual(
    new Map([
      [0, "30 石"],
      [1, "30 石"],
    ]),
  );
  expect(result.draw).toBe(true);
});

test("脱落で決まる結果は勝者名と脱落理由を表示する", () => {
  const result = describeResult({
    placements: [
      { seat: 0, rank: 2 },
      { seat: 1, rank: 1 },
    ],
    detail: {
      reason: "last_player",
      stones: [30, 5],
      eliminations: [{ seat: 0, reason: "disconnected" }],
    },
  });
  expect(result.summary).toMatchObject({
    kind: "loss",
    cause: "disconnected",
    loser: 0,
    winner: { seat: 1 },
  });
  expect(resultText(result.summary, (seat) => (seat === 1 ? "花子" : undefined), 0)).toBe(
    "接続が切れました。花子さんの勝ちです。",
  );
  expect(result.notes).toEqual(new Map([[0, "切断"]]));
  expect(result.draw).toBe(false);
});

test("脱落の理由が記録されていない結果は立場に合う文を表示する", () => {
  const result = describeResult({
    placements: [
      { seat: 0, rank: 2 },
      { seat: 1, rank: 1 },
    ],
    detail: { reason: "last_player", stones: [4, 5] },
  });
  expect(result.summary).toMatchObject({
    kind: "loss",
    cause: "dropped",
    loser: 0,
    winner: { seat: 1 },
  });
  expect(resultText(result.summary, (seat) => (seat === 1 ? "花子" : undefined), 0)).toBe(
    "対局から抜けました。花子さんの勝ちです。",
  );
  expect(result.notes).toEqual(new Map());
});

test("規則が自動で追加する出来事を判定する", () => {
  const types = ["started", "placed", "passed", "forfeited"];
  expect(types.filter((type) => isAutomaticEvent({ type }))).toEqual(["passed"]);
});

test("着手と退室を色で表す", () => {
  const initial = reversi.initialState(reversi.defaultSettings, 2);
  const state = reversi.apply(initial, { type: "started", at: 0, black: 1 });
  const before = reversi.view(state, { kind: "spectator" });
  expect(
    describeStep({
      before,
      events: [{ type: "placed", seat: 1, x: 3, y: 2, at: 1 }],
    }),
  ).toMatchObject({ mark: "黒", text: "D3", move: true });
  expect(
    describeStep({
      before,
      events: [{ type: "forfeited", seat: 1, reason: "left", at: 2 }],
    }),
  ).toMatchObject({ mark: "黒", text: "退室", move: false });
});
