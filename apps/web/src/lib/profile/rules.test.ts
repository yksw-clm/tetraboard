import { expect, test } from "vitest";
import {
  defaultName,
  isDefaultNameShape,
  isReservedDisplayName,
  parseDisplayName,
  parseHandle,
} from "./rules";

test("名前は前後の空白を除いて書記素で数え、URL と制御文字を断る", () => {
  const name = "👩‍👩‍👧‍👦".repeat(10);
  expect(parseDisplayName(`　${name} `)).toBe(name);
  for (const invalid of ["", "　", name + "字", "a\nb", "\t名前", "example.jp", "http://a"]) {
    expect(parseDisplayName(invalid)).toBeNull();
  }
  for (const shape of ["ゲスト3f9a", "プレイヤー3F9A", "ゲスト１２ａｂ", " プレイヤー0000 "]) {
    expect(parseDisplayName(shape)).toBeNull();
  }
  expect(parseDisplayName("ゲスト3f9")).toBe("ゲスト3f9");
  expect(parseDisplayName("ゲストさん")).toBe("ゲストさん");
  expect(defaultName("account1234", false)).toBe("ゲスト1234");
  expect(defaultName("account1234", true)).toBe("プレイヤー1234");
});

test("ID は小文字にそろえ、予約語と不正な文字数や文字を断る", () => {
  expect(parseHandle(" @Ex_123 ")).toEqual({ handle: "ex_123" });
  expect(parseHandle(null)).toEqual({ handle: null });
  expect(parseHandle(" ")).toEqual({ handle: null });
  for (const id of ["@ADMIN", "guest_abc", "tetraboard"]) {
    expect(parseHandle(id)).toEqual({ error: "reserved" });
  }
  for (const id of ["ab", "a".repeat(21), "あいう", "a-b", "@"]) {
    expect(parseHandle(id)).toEqual({ error: "invalid" });
  }
});

test("退会した人の表示名は空白や半角カナを使っても名乗れない", () => {
  expect(parseDisplayName("退会したプレイヤー")).toBeNull();
  expect(parseDisplayName("　退会したﾌﾟﾚｲﾔｰ ")).toBeNull();
  expect(parseDisplayName("退会したプレイヤー達")).toBe("退会したプレイヤー達");
});

test("文字の形や見えない文字が違っても予約の名前と判定する", () => {
  for (const name of [
    "ゲ\uFE0Fスト１２ａｂ",
    "プレイヤーＡ\u200BＢ１２",
    "プレイヤーＡ\u200DＢ１２",
  ]) {
    expect(isDefaultNameShape(name)).toBe(true);
    expect(isReservedDisplayName(name)).toBe(true);
    expect(parseDisplayName(name)).toBeNull();
  }
  for (const name of ["退会したﾌﾟﾚｲﾔｰ", "退会したプ\uFE0Fレイヤー", "退会したプ\u2060レイヤー"]) {
    expect(isReservedDisplayName(name)).toBe(true);
    expect(parseDisplayName(name)).toBeNull();
  }
  expect(parseDisplayName("すずめ")).toBe("すずめ");
  expect(parseDisplayName("葛\u{E0100}❤️")).toBe("葛\u{E0100}❤️");
});
