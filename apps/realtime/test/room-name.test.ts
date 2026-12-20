import { parseRoomName } from "@tetraboard/realtime-api";
import { expect, test } from "vitest";

test("ルーム名の前後の空白を取る", () => {
  expect(parseRoomName("  友達の 部屋　")).toBe("友達の 部屋");
});

test("ルーム名の長さを書記素で数える", () => {
  const grapheme = "👩‍👩‍👧‍👦";
  expect(parseRoomName(grapheme.repeat(20))).toBe(grapheme.repeat(20));
  expect(parseRoomName(grapheme.repeat(21))).toBeNull();
});

test.each(["", "　", "ルーム\r\n", "a\u0000b", "a\u0085b", "a\u2028b", "HTTP", "www.", "１a.jp"])(
  "不正なルーム名 %j を断る",
  (name) => expect(parseRoomName(name)).toBeNull(),
);
