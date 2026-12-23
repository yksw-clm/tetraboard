import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 画面と同じトークンで確認する。
import "@tetraboard/ui/tokens.css";
import PlayerRecords from "./PlayerRecords.svelte";
import type { MypageData } from "./records.ts";

test("375px でバッジが 1 行に収まり、プレートの累計で列が広がらない", async () => {
  await page.viewport(375, 664);
  const mypage: MypageData = {
    createdAt: null,
    total: 63,
    standings: [{ gameId: "four-shogi", mode: "singles", result: 2, count: 63 }],
    ratings: [],
    trends: [],
    tournamentWins: [],
    knockouts: [],
    tournaments: [],
    recent: { matches: [], before: null },
  };
  const screen = await render(PlayerRecords, {
    mypage,
    badges: "progress",
    matchesUrl: "/matches",
    now: 0,
  });
  const shelf = screen.getByRole("region", { name: "バッジ" });
  const buttons = shelf.getByRole("button");
  await expect.element(buttons).toHaveLength(5);
  const columns = () => buttons.elements().map((button) => button.getBoundingClientRect());
  const initial = columns();

  await screen.rerender({
    mypage: {
      ...mypage,
      total: 1500,
      standings: [{ gameId: "four-shogi", mode: "singles", result: 2, count: 1500 }],
    },
  });
  const first = shelf.getByRole("button", { name: "四人将棋 対局数 星3 累計1,500局" });
  // ★3 の累計は絵のプレートに重ねる（ADR 0189）。
  await expect.element(first.getByText("1500", { exact: true })).toBeVisible();
  const pill = first.getByText("1500", { exact: true }).element();
  const bounds = pill.getBoundingClientRect();
  const text = document.createRange();
  text.selectNodeContents(pill);
  expect(text.getBoundingClientRect().right).toBeLessThanOrEqual(bounds.right);

  const total = first.getByText("累計 1,500局", { exact: true }).element();
  const line = document.createRange();
  line.selectNodeContents(total);

  const row = columns();
  expect(line.getClientRects()).toHaveLength(1);
  expect(line.getBoundingClientRect().left).toBeGreaterThanOrEqual(row[0]!.left);
  expect(line.getBoundingClientRect().right).toBeLessThanOrEqual(row[0]!.right);
  const card = shelf.element().parentElement!.getBoundingClientRect();
  expect(card.right).toBeLessThanOrEqual(375);
  expect(bounds.left).toBeGreaterThanOrEqual(row[0]!.left);
  expect(bounds.right).toBeLessThanOrEqual(row[0]!.right);
  for (const [i, column] of row.entries()) {
    expect(column.top).toBe(row[0]!.top);
    expect(column.left).toBe(initial[i]!.left);
    expect(column.width).toBe(initial[i]!.width);
    expect(column.left).toBeGreaterThanOrEqual(card.left);
    expect(column.right).toBeLessThanOrEqual(card.right);
  }
});
