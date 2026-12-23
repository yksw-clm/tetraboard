import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 画面と同じトークンで確認する。
import "@tetraboard/ui/tokens.css";
import BadgeNotice from "./BadgeNotice.svelte";
import { badgeDefs } from "./catalog.ts";

const [games, wins, knockouts] = badgeDefs("four-shogi");
const summary = (button: Element) =>
  button.querySelector(".summary")?.textContent?.replace(/\s+/g, " ").trim();

test("一つのバッジはゲーム名を添えて、説明を直接開く", async () => {
  await page.viewport(1280, 800);
  const screen = await render(BadgeNotice, {
    gameId: "four-shogi",
    badges: [{ def: wins!, count: 15, tier: 2, next: 50 }],
  });
  const button = screen.getByRole("button", { name: "バッジを獲得 四人将棋 優勝数 星2" });
  await expect.element(button).toBeVisible();
  expect(summary(button.element())).toBe("四人将棋 · 優勝数 ★2");
  await button.click();
  const detail = screen.getByRole("dialog", { name: "優勝数" });
  await expect.element(detail.getByText("あと 35回")).toBeVisible();
});

test("三つのバッジは一覧から個別の説明を開く", async () => {
  await page.viewport(375, 548);
  const screen = await render(BadgeNotice, {
    gameId: "four-shogi",
    badges: [
      { def: games!, count: 100, tier: 3, next: null },
      { def: wins!, count: 15, tier: 2, next: 50 },
      { def: knockouts!, count: 3, tier: 1, next: 15 },
    ],
  });
  // 40px の絵には累計の数を出さないので、読み上げに入れる。
  const button = screen.getByRole("button", {
    name: "バッジを 3 つ獲得 四人将棋 対局数 星3 累計100局、優勝数 星2、撃破数 星1",
  });
  await expect.element(button).toBeVisible();
  expect(summary(button.element())).toBe("対局数 ★3 · 優勝数 ★2 · 撃破数 ★1");
  await button.click();
  const list = screen.getByRole("dialog", { name: "獲得したバッジ" });
  await expect.element(list.getByText("累計 100局")).toBeVisible();
  await list.getByRole("button", { name: /優勝数 ★2/ }).click();
  const detail = screen.getByRole("dialog", { name: "優勝数" });
  await expect.element(detail.getByText("あと 35回")).toBeVisible();
  await detail.getByRole("button", { name: "閉じる" }).click();
  await expect.element(list).toBeVisible();
});
