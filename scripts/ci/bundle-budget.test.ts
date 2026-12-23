import { expect, test } from "bun:test";
import { budgetMarkdown, budgetRows, growthWarnings, overBudget } from "./bundle-budget";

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

test("予算と main の計測があるルートだけ差を出す", () => {
  const current = { commit: null, routes: { "/(app)": 3072, "/rooms/[roomId]": 1024 } };
  const limits = new Map([["/(app)", 2048]]);
  const base = { commit: "abc123", routes: { "/(app)": 1024 } };
  const rows = budgetRows(current, limits, base);
  expect(rows).toEqual([
    { id: "/(app)", gzip: 3072, limit: 2048, delta: 2048 },
    { id: "/rooms/[roomId]", gzip: 1024, limit: undefined, delta: undefined },
  ]);
  expect(budgetMarkdown(rows, base)).toContain("比較元のコミット: `abc123`");
  expect(budgetMarkdown(rows, base)).toContain("| `/(app)` | 3.0 | 2.0 | -1.0 | +2.0 |");
  expect(budgetMarkdown(rows, base)).toContain("| `/rooms/[roomId]` | 1.0 | — | — | — |");
  expect(budgetMarkdown(budgetRows(current, limits))).toContain(
    "| `/(app)` | 3.0 | 2.0 | -1.0 | — |",
  );
  expect(overBudget(rows)).toEqual([rows[0]!]);
});

test("main より 2048 バイト以上増えたルートだけ警告する", () => {
  const sizes = [
    { id: "/a", gzip: 4096, delta: 2048 },
    { id: "/b", gzip: 4096, delta: 2047 },
    { id: "/c", gzip: 4096, delta: -2048 },
    { id: "/d", gzip: 4096 },
  ];
  expect(growthWarnings(sizes)).toEqual([sizes[0]!]);
});
