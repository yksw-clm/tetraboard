import { expect, test } from "vitest";
import {
  messageLength,
  parseFavoriteGames,
  parseProfileMessage,
  readFavoriteGames,
  readProfileMessage,
} from "./details.ts";

test("ひとことは前後の空白を除いた書記素で数え、空は未設定にする", () => {
  const message = "👩‍👩‍👧‍👦".repeat(30);
  expect(messageLength(` ${message}　`)).toBe(30);
  expect(parseProfileMessage(` ${message}　`)).toBe(message);
  expect(parseProfileMessage(null)).toBeNull();
  expect(parseProfileMessage(" 　")).toBeNull();
  expect(readProfileMessage(undefined)).toBeNull();
});

test("ひとことに使えない文字や長さを断り、保存済みでも表示しない", () => {
  for (const value of [
    "あ".repeat(31),
    "https://example.test",
    "対局\n募集中",
    "\nよろしく",
    "あ\u0000",
  ]) {
    expect(parseProfileMessage(value)).toBeUndefined();
    expect(readProfileMessage(value)).toBeNull();
  }
  expect(parseProfileMessage(undefined)).toBeUndefined();
  expect(parseProfileMessage(30)).toBeUndefined();
});

test("好きなゲームは一覧の順にそろえ、不正な入力を断る", () => {
  expect(parseFavoriteGames(["reversi", "four-shogi"])).toEqual(["four-shogi", "reversi"]);
  expect(parseFavoriteGames([])).toEqual([]);
  for (const value of [
    null,
    "shogi",
    [1],
    ["unknown"],
    ["shogi", "shogi"],
    ["four-shogi", "gomoku", "shogi", "reversi"],
  ]) {
    expect(parseFavoriteGames(value)).toBeUndefined();
  }
});

test("保存済みの好きなゲームは、一覧にある ID だけを一覧の順に 3 つまで読む", () => {
  expect(
    readFavoriteGames('["reversi", "shogi", 8, "unknown", "gomoku", "four-shogi", "shogi"]'),
  ).toEqual(["four-shogi", "gomoku", "shogi"]);
  for (const stored of [null, undefined, "", "{", '"shogi"', '{"game":"shogi"}']) {
    expect(readFavoriteGames(stored)).toEqual([]);
  }
});
