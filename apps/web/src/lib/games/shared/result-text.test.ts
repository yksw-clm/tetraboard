import { expect, test } from "vitest";
import { resultText, type LossCause, type ResultSummary, type WinCause } from "./result-text";

const seatName = (seat: number) => ["太郎", "花子"][seat];
const fallback = "対局が終わりました。";
const winner = { seat: 1 };

test.each([
  [
    "resigned",
    "投了しました。花子さんの勝ちです。",
    "太郎さんの投了で勝ちました。",
    "太郎さんの投了で、花子さんの勝ちです。",
  ],
  [
    "timeout",
    "時間切れになりました。花子さんの勝ちです。",
    "太郎さんの時間切れで勝ちました。",
    "太郎さんの時間切れで、花子さんの勝ちです。",
  ],
  [
    "left",
    "退室しました。花子さんの勝ちです。",
    "太郎さんの退室で勝ちました。",
    "太郎さんの退室で、花子さんの勝ちです。",
  ],
  [
    "disconnected",
    "接続が切れました。花子さんの勝ちです。",
    "太郎さんの切断で勝ちました。",
    "太郎さんの切断で、花子さんの勝ちです。",
  ],
  [
    "dropped",
    "対局から抜けました。花子さんの勝ちです。",
    "太郎さんが抜けたため勝ちました。",
    "太郎さんが抜けたため、花子さんの勝ちです。",
  ],
  [
    "checkmate",
    "詰みました。花子さんの勝ちです。",
    "太郎さんが詰んで勝ちました。",
    "太郎さんが詰んで、花子さんの勝ちです。",
  ],
  [
    "no_legal_actions",
    "合法手がなくなりました。花子さんの勝ちです。",
    "太郎さんの合法手がなくなり、勝ちました。",
    "太郎さんの合法手がなくなり、花子さんの勝ちです。",
  ],
  [
    "no_legal_moves",
    "打てる点がなくなりました。花子さんの勝ちです。",
    "太郎さんの打てる点がなくなり、勝ちました。",
    "太郎さんの打てる点がなくなり、花子さんの勝ちです。",
  ],
  [
    "perpetual_check",
    "連続王手の千日手で負けになりました。花子さんの勝ちです。",
    "太郎さんの連続王手の千日手で勝ちました。",
    "太郎さんの連続王手の千日手で、花子さんの勝ちです。",
  ],
  [
    "impasse",
    "持将棋で駒の点数が足りませんでした。花子さんの勝ちです。",
    "持将棋で太郎さんの点数が足りず、勝ちました。",
    "持将棋で太郎さんの点数が足りず、花子さんの勝ちです。",
  ],
  [
    "invalid_declaration",
    "入玉宣言の条件を満たしませんでした。花子さんの勝ちです。",
    "太郎さんの入玉宣言が条件を満たさず、勝ちました。",
    "太郎さんの入玉宣言が条件を満たさず、花子さんの勝ちです。",
  ],
] satisfies [LossCause, string, string, string][])(
  "%s を対局者と観戦者の立場で表示する",
  (cause, self, won, other) => {
    const summary = { kind: "loss", cause, loser: 0, winner, fallback } as const;
    expect(resultText(summary, seatName, 0)).toBe(self);
    expect(resultText(summary, seatName, 1)).toBe(won);
    expect(resultText(summary, seatName, 2)).toBe(other);
    expect(resultText(summary, seatName, null)).toBe(other);
  },
);

test.each([
  ["five", "5 つ並べて勝ちました。", "花子さんが 5 つ並べて勝ちました。"],
  ["declaration", "入玉宣言で勝ちました。", "花子さんが入玉宣言で勝ちました。"],
  ["last_player", "最後まで残って勝ちました。", "最後まで残った花子さんの勝ちです。"],
  ["ranked", "順位がすべて決まりました。", "順位がすべて決まりました。花子さんの勝ちです。"],
  [
    "board_full_stones",
    "盤が埋まりました。石の数で勝ちました。",
    "盤が埋まりました。石の多い花子さんの勝ちです。",
  ],
  [
    "all_passed_stones",
    "2 人とも置けなくなりました。石の数で勝ちました。",
    "2 人とも置けなくなりました。石の多い花子さんの勝ちです。",
  ],
] satisfies [WinCause, string, string][])(
  "%s を勝者と観戦者の立場で表示する",
  (cause, won, other) => {
    const summary = { kind: "win", cause, winner, fallback } as const;
    expect(resultText(summary, seatName, 1)).toBe(won);
    expect(resultText(summary, seatName, null)).toBe(other);
  },
);

test.each([
  [0, "投了しました。黒・赤チームの勝ちです。"],
  [1, "太郎さんの投了で勝ちました。"],
  [2, "太郎さんの投了で、黒・赤チームの勝ちです。"],
  [3, "太郎さんの投了で勝ちました。"],
  [null, "太郎さんの投了で、黒・赤チームの勝ちです。"],
] as const)("ダブルスの投了を自席 %s の立場で表示する", (ownSeat, text) => {
  const summary: ResultSummary = {
    kind: "loss",
    cause: "resigned",
    loser: 0,
    winner: { team: "黒・赤", seats: [1, 3] },
    fallback,
  };
  expect(resultText(summary, seatName, ownSeat)).toBe(text);
});

const loss = { kind: "loss", cause: "resigned", loser: 0, winner, fallback } as const;
const win = { kind: "win", cause: "five", winner, fallback } as const;
test.each([
  [loss, 0, 0, fallback],
  [loss, 1, 1, fallback],
  [loss, null, 0, fallback],
  [loss, null, 1, fallback],
  [win, null, 0, fallback],
  [loss, 0, 1, "投了しました。花子さんの勝ちです。"],
  [loss, 1, 0, "太郎さんの投了で勝ちました。"],
  [win, 1, undefined, "5 つ並べて勝ちました。"],
] as const)("文に必要な名前だけを使う (%#)", (summary, ownSeat, namedSeat, text) => {
  expect(
    resultText(summary, (seat) => (seat === namedSeat ? seatName(seat) : undefined), ownSeat),
  ).toBe(text);
});
