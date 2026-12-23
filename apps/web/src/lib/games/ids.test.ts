import { expect, test } from "vitest";
import { hasGame, playableGameIds } from "./ids";
import { gameIds } from "./index";

test("遊べるゲームの ID は対局部品の表と一致する", () => {
  expect(playableGameIds).toEqual(new Set(gameIds()));
  expect(gameIds().every(hasGame)).toBe(true);
  expect(hasGame("unknown")).toBe(false);
});
