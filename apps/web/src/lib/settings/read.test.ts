import { expect, test } from "vitest";
import { readSound, writeSound } from "./read";

test.each(["off", "low", "medium", "high"])("%s を読み取る", (sound) => {
  expect(readSound(JSON.stringify({ sound }))).toBe(sound);
});

test.each([null, "", "{", "{}", "null", "[]", '{"sound":2}', '{"sound":"loud"}'])(
  "読めない保存値 %s は既定に戻す",
  (raw) => expect(readSound(raw)).toBe("medium"),
);

test("知らない項目を残したまま効果音を書き換える", () => {
  expect(JSON.parse(writeSound('{"sound":"low","theme":"dark"}', "off"))).toEqual({
    sound: "off",
    theme: "dark",
  });
});

test.each([null, "", "{", "null", "[]", "3"])("読めない保存値 %s は捨てて書く", (raw) => {
  expect(writeSound(raw, "high")).toBe('{"sound":"high"}');
});
