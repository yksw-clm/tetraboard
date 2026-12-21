import { expect, test } from "vitest";
import { forfeitCopy, resolveMatchSettings, timeControlLabels } from "./presentation";
import { waitingNote } from "./mode";
import { timeOptionLabel } from "./time-control";

const defaultSettings = {
  mode: "singles",
  timeControl: { mainMs: 300_000, byoyomiMs: 30_000 },
} as const;
const selected = { mode: "doubles", timeControl: { mainMs: 0, byoyomiMs: 10_000 } } as const;
const view = { mode: "doubles", clock: { timeControl: { mainMs: 60_000, byoyomiMs: 0 } } } as const;
const rules = {
  defaultSettings,
  parseSettings: (input: unknown) => (input === selected ? selected : null),
};

test("待合せでも対局の view があっても、作成時の設定を使う", () => {
  expect(resolveMatchSettings(selected, rules, null)).toEqual(selected);
  expect(resolveMatchSettings(selected, rules, view)).toEqual(selected);
});

test.each([undefined, { mode: "unknown" }])(
  "設定 %j が読めないときは view か既定値を使う",
  (input) => {
    expect(resolveMatchSettings(input, rules, view)).toEqual({
      mode: view.mode,
      timeControl: view.clock.timeControl,
    });
    expect(resolveMatchSettings(input, rules, null)).toEqual(defaultSettings);
  },
);

test.each([
  [300_000, 30_000, "5分", "30秒", "5分＋30秒", "5分＋秒読み30秒"],
  [0, 30_000, "なし", "30秒", "持ち時間なし＋30秒", "持ち時間なし＋30秒"],
  [60_000, 0, "1分", "なし", "1分＋秒読みなし", "1分＋秒読みなし"],
])(
  "持ち時間 %i ms、秒読み %i ms の選択肢と見出しを表示する",
  (mainMs, byoyomiMs, main, byoyomi, heading, chip) => {
    expect(timeOptionLabel("main", mainMs)).toBe(main);
    expect(timeOptionLabel("byoyomi", byoyomiMs)).toBe(byoyomi);
    expect(timeControlLabels("singles", { mainMs, byoyomiMs })).toEqual({
      subtitle: `シングルス・${heading}`,
      chips: ["シングルス", chip],
      waitingSubtitle: heading,
    });
  },
);

test("待合せの説明は、ダブルスでだけ組み方とチームの抽選を伝える", () => {
  expect(waitingNote("singles", "方角（南・西・北・東）")).toBe(
    "方角（南・西・北・東）は始めるときに抽選で決まります。",
  );
  expect(waitingNote("doubles", "方角（南・西・北・東）")).toBe(
    "ダブルス: 2 人ずつのチームで戦います。方角（南・西・北・東）とチームは始めるときに抽選で決まります。",
  );
});

test("脱落の理由ごとに勝因を表示する", () => {
  expect(forfeitCopy.resigned.winCause).toBe("相手の投了で");
  expect(forfeitCopy.left.winCause).toBe("相手の退出で");
  expect(forfeitCopy.timeout.winCause).toBe("相手の時間切れで");
  expect(forfeitCopy.disconnected.winCause).toBe("相手の切断で");
});
