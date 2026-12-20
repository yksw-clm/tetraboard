import { parseRoomName } from "@tetraboard/realtime-api";
import { expect, test } from "vitest";
import { lobbyGames } from "./catalog";
import { defaultRoomName } from "./room-name";

test("長い表示名は先頭の17書記素を使う", () => {
  const grapheme = "👩🏽‍💻";
  const name = defaultRoomName(grapheme.repeat(25), "四人将棋");
  expect(name).toBe(`${grapheme.repeat(17)}の部屋`);
  expect(parseRoomName(name)).toBe(name);
});

test.each(["Mr.Tanaka", "www.example", "仲間\nたち"])(
  "表示名 %j を使えないときはゲーム名を使う",
  (display) => {
    expect(defaultRoomName(display, "四人将棋")).toBe("四人将棋の部屋");
  },
);

test.each(lobbyGames)("ゲーム名 $name の初期値はルーム名として使える", ({ name }) => {
  const fallback = defaultRoomName("www.example", name);
  expect(fallback).toBe(`${name}の部屋`);
  expect(parseRoomName(fallback)).toBe(fallback);
});

test("ゲーム名も使えないときは有効なルーム名を返す", () => {
  const fallback = defaultRoomName("www.example", "www.example");
  expect(fallback).toBe("ルーム");
  expect(parseRoomName(fallback)).toBe(fallback);
});
