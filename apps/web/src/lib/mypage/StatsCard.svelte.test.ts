import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import type { Standing } from "./records.ts";
import StatsCard from "./StatsCard.svelte";

const empty = { standings: [], ratings: [], trends: [], tournamentWins: [], knockouts: [] };
const standings: Standing[] = [{ gameId: "four-shogi", mode: "singles", result: 2, count: 63 }];

test("進み具合を 4 種類出し、ダブルスに切り替えても残す", async () => {
  await page.viewport(390, 664);
  const screen = await render(StatsCard, { ...empty, standings, badges: "progress" });
  const shelf = screen.getByRole("region", { name: "バッジ" });
  await expect.element(shelf.getByRole("heading", { name: "バッジ" })).toBeVisible();
  await expect.element(shelf.getByRole("button")).toHaveLength(4);
  await expect.element(shelf.getByText("1/4", { exact: true })).toBeVisible();
  await expect.element(shelf.getByText("63/100局")).toBeVisible();
  await expect
    .element(shelf.getByRole("button", { name: "四人将棋 優勝数 未獲得 0回 次は3回" }))
    .toBeVisible();
  await screen.getByRole("button", { name: "ダブルス" }).click();
  const games = shelf.getByRole("button", { name: "四人将棋 対局数 星2 63局 次は100局" });
  await games.click();
  const dialog = page.getByRole("dialog", { name: "対局数" });
  await expect.element(dialog.getByText("あと 37局")).toBeVisible();
  await expect.element(dialog.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "63");
  await dialog.getByRole("button", { name: "閉じる" }).click();
  await expect.element(dialog).not.toBeInTheDocument();
  await screen.rerender({ standings: [{ ...standings[0]!, count: 128 }] });
  await expect.element(shelf.getByText("累計 128局")).toBeVisible();
});

test("公開用は取ったバッジだけ出し、説明に残りの数や棒を出さない", async () => {
  await page.viewport(1280, 800);
  const screen = await render(StatsCard, { ...empty, standings, badges: "earned" });
  const shelf = screen.getByRole("region", { name: "バッジ" });
  await expect.element(shelf.getByRole("button")).toHaveLength(1);
  await shelf.getByRole("button", { name: "四人将棋 対局数 星2 63局" }).click();
  const dialog = page.getByRole("dialog", { name: "対局数" });
  await expect.element(dialog.getByText("達成", { exact: true })).toHaveLength(2);
  await expect.element(dialog.getByText(/あと/)).not.toBeInTheDocument();
  await expect.element(dialog.getByRole("progressbar")).not.toBeInTheDocument();
  await dialog.getByRole("button", { name: "閉じる" }).click();
  await screen.rerender({ standings: [] });
  await expect.element(shelf).not.toBeInTheDocument();
  await screen.rerender({ badges: "progress" });
  await expect.element(shelf.getByText("0/4")).toBeVisible();
});
