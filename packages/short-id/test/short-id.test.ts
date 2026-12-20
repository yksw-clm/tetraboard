import { expect, test } from "vitest";
import { isShortId, newShortId } from "../src/index";

test("10 バイトの下位 5 ビットを使う", () => {
  expect(newShortId(() => Uint8Array.of(32, 33, 34, 35, 36, 250, 251, 252, 253, 255))).toBe(
    "01234tvwxz",
  );
});

test("公開 ID の文字と長さを確かめる", () => {
  const ids = Array.from({ length: 10 }, () => newShortId());
  expect(ids.every(isShortId)).toBe(true);
  expect(new Set(ids).size).toBe(ids.length);
  for (const invalid of [
    "012345678",
    "01234567890",
    "012345678I",
    "012345678u",
    "012345678o",
    "012345678l",
    "012345678i",
  ]) {
    expect(isShortId(invalid)).toBe(false);
  }
});
