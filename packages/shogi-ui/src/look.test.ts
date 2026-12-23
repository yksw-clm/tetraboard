import { expect, test } from "vitest";
import clearPieces from "../assets/pieces-clear.webp?no-inline";
import darkPieces from "../assets/pieces-dark.webp?no-inline";
import futamojiPieces from "../assets/pieces-futamoji.webp?no-inline";
import { shogiLook, standardLook } from "./look";

test.each([
  ["clear", clearPieces],
  ["dark", darkPieces],
  ["futamoji", futamojiPieces],
])("%s は組ごとの駒と無地の盤を使う", (id, pieces) => {
  expect(shogiLook(id)).toMatchObject({ id, pieces, board: null });
});

test("知らない組の ID は標準で描く", () => {
  expect(shogiLook("unknown")).toBe(standardLook);
});
