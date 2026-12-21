import { expect, test } from "vitest";
import { readSound } from "./read";

test.each(["off", "low", "medium", "high"])("%s を読み取る", (sound) => {
  expect(readSound(JSON.stringify({ sound }))).toBe(sound);
});

test.each([null, "", "{", "{}", "null", "[]", '{"sound":2}', '{"sound":"loud"}'])(
  "読めない保存値 %s は既定に戻す",
  (raw) => expect(readSound(raw)).toBe("medium"),
);
