import { shogi, type ShogiView } from "@tetraboard/shogi";
import { expect, test } from "vitest";
import { describeResult, orderSeats, isAutomaticEvent } from "./presentation";
import { enteringKing, start } from "./test-fixtures";

const seatName = (seat: number) => ["後手太郎", "先手花子"][seat];

test("待合せは席 0、対局者は自席、観戦者は先手を手前にする", () => {
  const sides = ["north", "south"] as const;
  expect(orderSeats(null, 1)).toEqual([0, 1]);
  expect(orderSeats(sides, 0)).toEqual([0, 1]);
  expect(orderSeats(sides, 1)).toEqual([1, 0]);
  expect(orderSeats(sides, null)).toEqual([1, 0]);
});

const results: ReadonlyArray<[NonNullable<ShogiView["result"]>["reason"], boolean, string]> = [
  ["checkmate", false, "詰み"],
  ["no_legal_actions", false, "合法手がなく"],
  ["perpetual_check", false, "連続王手の千日手"],
  ["repetition", true, "千日手"],
  ["impasse", true, "持将棋で引き分け"],
  ["impasse", false, "駒の点数が足りなかった側の負け"],
  ["declaration", true, "入玉宣言により引き分け"],
  ["declaration", false, "宣言した側の勝ち"],
  ["invalid_declaration", false, "入玉宣言の条件を満たさなかった側の負け"],
  ["move_limit", true, "500 手"],
  ["resigned", false, "投了しました"],
  ["timeout", false, "時間切れになりました"],
  ["left", false, "退出しました"],
  ["disconnected", false, "接続が切れました"],
];
test.each(results)("%s の終わり方を表示する（引き分け: %s）", (reason, draw, copy) => {
  const state = start();
  const game = shogi.view(
    { ...state, status: "finished", turn: null, result: { reason, winner: draw ? null : "south" } },
    { kind: "spectator" },
  );
  const result = describeResult(game, [])!;
  expect(result.reason(() => undefined)).toContain(copy);
  expect(result.draw).toBe(draw);
  expect(result.reason(seatName).includes("先手花子さんの勝ちです。")).toBe(!draw);
  expect(result.reason(draw ? seatName : () => undefined)).toContain(copy);
});

test.each([
  [
    "impasse",
    [
      [0, "26 点"],
      [1, "27 点"],
    ],
  ],
  ["declaration", [[1, "0 点"]]],
] as const)("%s で裁定に使った側の点数を表示する", (reason, points) => {
  const game = shogi.view(
    { ...enteringKing(), status: "finished", turn: null, result: { reason, winner: "south" } },
    { kind: "spectator" },
  );
  expect([...describeResult(game, [])!.stats!]).toEqual(points);
});

test("規則が自動で追加する出来事を判定する", () => {
  const types = ["started", "played", "drawProposal", "declared", "forfeited"];
  expect(types.filter((type) => isAutomaticEvent({ type }))).toEqual([]);
});
