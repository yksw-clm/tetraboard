import { expect, test } from "vitest";
import { playerProfile } from "#lib/profile/players.ts";
import {
  averageLabel,
  clockLabel,
  countdown,
  dateLabel,
  pointsLabel,
  tieNotes,
  timeLabel,
  type StandingRow,
} from "./display.ts";

test.each([
  [0, 30_000, "秒読み30秒"],
  [300_000, 0, "5分・切れ負け"],
  [300_000, 30_000, "5分＋秒読み30秒"],
  [180_000, 15_000, "3分＋秒読み15秒"],
  [120_000, 10_000, "2分＋秒読み10秒"],
])("時計 %i / %i を %s と表示する", (mainMs, byoyomiMs, label) => {
  expect(clockLabel({ mainMs, byoyomiMs })).toBe(label);
});

test("点は末尾の 0 を省き、平均順位は小数 2 桁でそろえる", () => {
  expect([60, 40, 33].map(pointsLabel)).toEqual(["5", "3.33", "2.75"]);
  expect(averageLabel(5, 3)).toBe("1.67位");
  expect(averageLabel(14, 7)).toBe("2.00位");
});

test("日付と時刻は日本時間で、年が変わると年を付ける", () => {
  const start = Date.UTC(2026, 11, 26, 11);
  expect(dateLabel(start, start)).toBe("12月26日(土)");
  expect(dateLabel(start, start, true)).toBe("2026年12月26日(土)");
  expect(dateLabel(start, Date.UTC(2026, 11, 31, 15))).toBe("2026年12月26日(土)");
  expect(timeLabel(start)).toBe("20:00");
  expect(countdown(start, start - 52 * 3_600_000)).toBe("あと 2日 4時間");
  expect(countdown(start, start - 19 * 60_000)).toBe("あと 19分");
});

function standing(key: string, rank: number, knockouts: number, rankSum: number): StandingRow {
  return { key, rank, knockouts, rankSum, player: playerProfile(key), units: 40, games: 3 };
}

test("四人将棋は撃破で分かれた人と、同じ撃破で平均順位が分かれた人に値を出す", () => {
  const first = standing("a", 1, 7, 6);
  const other = standing("b", 2, 6, 5);
  expect([...tieNotes([first, other], "four-shogi")]).toEqual([
    ["a", "撃破 7"],
    ["b", "撃破 6"],
  ]);
  expect([...tieNotes([first, { ...other, knockouts: 7 }], "four-shogi")]).toEqual([
    ["a", "平均順位 2.00位"],
    ["b", "平均順位 1.67位"],
  ]);
});

test("同順位、同点の相手がいないとき、旧版では順位を分けた値を表示しない", () => {
  const first = standing("a", 1, 7, 6);
  const second = { ...first, key: "b", rankSum: 4, games: 2 };
  expect(tieNotes([first, second], "four-shogi").size).toBe(0);
  expect(tieNotes([first, { ...second, units: 30 }], "four-shogi").size).toBe(0);
  expect(
    tieNotes(
      [
        { ...first, rankSum: undefined, knockouts: undefined },
        { ...second, rank: 2, rankSum: undefined, knockouts: undefined },
      ],
      "four-shogi",
    ).size,
  ).toBe(0);
});

test("四人リバーシで撃破を渡されても平均順位だけで比べる", () => {
  const first = standing("a", 1, 0, 5);
  const second = standing("b", 2, 7, 6);
  expect([...tieNotes([first, second], "four-reversi")]).toEqual([
    ["a", "平均順位 1.67位"],
    ["b", "平均順位 2.00位"],
  ]);
});

test("3 人が同じ点なら、撃破がひとりだけの人は撃破、撃破が同じ 2 人は平均順位を出す", () => {
  const notes = tieNotes(
    [standing("a", 1, 7, 6), standing("b", 2, 5, 5), standing("c", 3, 5, 7)],
    "four-shogi",
  );
  expect([...notes]).toEqual([
    ["a", "撃破 7"],
    ["b", "平均順位 1.67位"],
    ["c", "平均順位 2.33位"],
  ]);
});

test("四人リバーシは撃破を出さず、平均順位だけを出す", () => {
  const notes = tieNotes([standing("a", 1, 7, 5), standing("b", 2, 3, 6)], "four-reversi");
  expect([...notes]).toEqual([
    ["a", "平均順位 1.67位"],
    ["b", "平均順位 2.00位"],
  ]);
});

test("ちょうど N 日のときは 0 時間を付けない", () => {
  const start = Date.UTC(2026, 11, 26, 11);
  expect(countdown(start, start - 72 * 3_600_000 - 10 * 60_000)).toBe("あと 3日");
});
