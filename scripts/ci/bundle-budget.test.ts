import { expect, test } from "bun:test";
import { overBudget } from "./bundle-budget";

test("ページごとの上限を超えたものだけを返す", () => {
  const over = { id: "/(app)", gzip: 1025, limit: 1024 };
  expect(
    overBudget([
      over,
      { id: "/games/[gameId]/practice", gzip: 2048, limit: 2048 },
      { id: "/rooms/[roomId]", gzip: 1023, limit: 1024 },
    ]),
  ).toEqual([over]);
});
