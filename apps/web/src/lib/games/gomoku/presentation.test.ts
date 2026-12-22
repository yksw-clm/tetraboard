import { gomoku } from "@tetraboard/gomoku";
import type { GomokuOutcomeDetail } from "@tetraboard/gomoku";
import { expect, test } from "vitest";
import {
  describeStep,
  describeResult,
  forbiddenLabel,
  orderSeats,
  isAutomaticEvent,
} from "./presentation";

test("未着席の開始前は席 0、観戦時は黒、自分がいれば自分を手前に置く", () => {
  expect(orderSeats(null, null)).toEqual([0, 1]);
  expect(orderSeats(null, 1)).toEqual([1, 0]);
  expect(orderSeats(1, null)).toEqual([1, 0]);
  expect(orderSeats(1, 0)).toEqual([0, 1]);
  expect(orderSeats(0, 1)).toEqual([1, 0]);
});

test("禁手の種類を三三、四四、長連の順に表示する", () => {
  expect(forbiddenLabel([])).toBe("");
  expect(forbiddenLabel(["double_four"])).toBe("四四");
  expect(forbiddenLabel(["overline", "double_three", "double_four"])).toBe("三三・四四・長連");
});

const cases: { detail: GomokuOutcomeDetail; text: string; notes: [number, string][] }[] = [
  {
    detail: { reason: "five", stones: [4, 5], lines: [], eliminations: [] },
    text: "5 つ並びました。花子さんの勝ちです。",
    notes: [[1, "五連"]],
  },
  {
    detail: { reason: "board_full", stones: [112, 113], lines: [], eliminations: [] },
    text: "盤が埋まりました。引き分けです。",
    notes: [],
  },
  {
    detail: { reason: "no_legal_moves", stones: [223, 1], lines: [], eliminations: [] },
    text: "黒の打てる点がなくなりました。白の勝ちです。",
    notes: [[0, "打てる点なし"]],
  },
  {
    detail: {
      reason: "last_player",
      stones: [4, 5],
      lines: [],
      eliminations: [{ seat: 0, reason: "resigned" }],
    },
    text: "相手の投了で、花子さんの勝ちです。",
    notes: [[0, "投了"]],
  },
];

test.each(cases)(
  "終局理由 $detail.reason の文、注記と引き分けを表示する",
  ({ detail, text, notes }) => {
    const draw = detail.reason === "board_full";
    const result = describeResult({
      placements: [
        { seat: 0, rank: draw ? 1 : 2 },
        { seat: 1, rank: 1 },
      ],
      detail,
    });
    expect(result.reason((seat) => (seat === 1 ? "花子" : "太郎"))).toBe(text);
    expect(result.notes).toEqual(new Map(notes));
    expect(result.draw).toBe(draw);
    expect(result.stats).toBeUndefined();
  },
);

test("脱落の理由が記録されていない結果は従来の文を表示する", () => {
  const result = describeResult({
    placements: [
      { seat: 0, rank: 2 },
      { seat: 1, rank: 1 },
    ],
    detail: { reason: "last_player", stones: [4, 5], lines: [] },
  });
  expect(result.reason((seat) => (seat === 1 ? "花子" : undefined))).toBe(
    "相手が抜けたため、花子さんの勝ちです。",
  );
  expect(result.notes).toEqual(new Map());
});

test("規則が自動で追加する出来事を判定する", () => {
  const types = ["started", "placed", "blocked", "forfeited"];
  expect(types.filter((type) => isAutomaticEvent({ type }))).toEqual(["blocked"]);
});

test("着手と退室を色で表し、自動の出来事を添える", () => {
  const initial = gomoku.initialState(gomoku.defaultSettings, 2);
  const state = gomoku.apply(initial, { type: "started", at: 0, black: 1 });
  const before = gomoku.view(state, { kind: "spectator" });
  expect(
    describeStep({
      before,
      events: [
        { type: "placed", seat: 1, x: 7, y: 7, at: 1 },
        { type: "blocked", seat: 1, at: 1 },
      ],
    }),
  ).toMatchObject({ mark: "黒", text: "H8", move: true, note: "黒の打てる点なし" });
  expect(
    describeStep({
      before,
      events: [{ type: "forfeited", seat: 1, reason: "left", at: 2 }],
    }),
  ).toMatchObject({ mark: "黒", text: "退室", move: false });
});
