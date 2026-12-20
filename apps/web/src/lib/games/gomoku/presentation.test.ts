import type { GomokuEnd } from "@tetraboard/gomoku";
import { expect, test } from "vitest";
import { describeResult, forbiddenLabel, orderSeats, isAutomaticEvent } from "./presentation";

test("開始前は席 0、観戦時は黒、自分がいれば自分を手前に置く", () => {
  expect(orderSeats(null, 1)).toEqual([0, 1]);
  expect(orderSeats(1, null)).toEqual([1, 0]);
  expect(orderSeats(1, 0)).toEqual([0, 1]);
  expect(orderSeats(0, 1)).toEqual([1, 0]);
});

test("禁手の種類を三三、四四、長連の順に表示する", () => {
  expect(forbiddenLabel([])).toBe("");
  expect(forbiddenLabel(["double_four"])).toBe("四四");
  expect(forbiddenLabel(["overline", "double_three", "double_four"])).toBe("三三・四四・長連");
});

const cases: { end: GomokuEnd; text: string; notes: [number, string][] }[] = [
  {
    end: { reason: "five", winner: 1, lines: [] },
    text: "5 つ並びました。花子さんの勝ちです。",
    notes: [[1, "五連"]],
  },
  { end: { reason: "board_full" }, text: "盤が埋まりました。引き分けです。", notes: [] },
  {
    end: { reason: "no_legal_moves", loser: 0 },
    text: "黒の打てる点がなくなりました。白の勝ちです。",
    notes: [[0, "打てる点なし"]],
  },
  {
    end: { reason: "last_player", loser: 0, forfeit: "resigned" },
    text: "相手が抜けたため、花子さんの勝ちです。",
    notes: [[0, "投了"]],
  },
];

test.each(cases)("終局理由 $end.reason の文、注記と引き分けを表示する", ({ end, text, notes }) => {
  const draw = end.reason === "board_full";
  const result = describeResult(
    {
      placements: [
        { seat: 0, rank: draw ? 1 : 2 },
        { seat: 1, rank: 1 },
      ],
      detail: { reason: end.reason, stones: [4, 5] },
    },
    end,
  );
  expect(result.reason((seat) => (seat === 1 ? "花子" : "太郎"))).toBe(text);
  expect(result.notes).toEqual(new Map(notes));
  expect(result.draw).toBe(draw);
  expect(result.stats).toBeUndefined();
});

test("規則が自動で追加する出来事を判定する", () => {
  const types = ["started", "placed", "blocked", "forfeited"];
  expect(types.filter((type) => isAutomaticEvent({ type }))).toEqual(["blocked"]);
});
