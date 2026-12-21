import { expect, test } from "vitest";
import { gameVersion } from "@tetraboard/realtime-api";

test("game の JSON が同じなら版は同じになり、内容が変わると版も変わる", () => {
  expect(gameVersion({ moveCount: 1 })).toBe(gameVersion({ moveCount: 1 }));
  expect(gameVersion({ moveCount: 1 })).not.toBe(gameVersion({ moveCount: 2 }));
  expect(gameVersion(null)).toMatch(/^[a-f0-9]{16}$/);
  expect(gameVersion(null)).not.toBe(gameVersion({ moveCount: 1 }));
});
