import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { autoAvatar } from "#lib/profile/avatars.ts";
import PlayerMenu from "./PlayerMenu.svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 実際のレイアウトと同じトークンを使う。
import "@tetraboard/ui/tokens.css";

test("375px の画面の左側にある札から開いたメニューがはみ出さない", async () => {
  await page.viewport(375, 548);
  const screen = await render(PlayerMenu, {
    accountId: "player01",
    name: "四つ葉",
    avatar: autoAvatar("player01"),
    side: "below",
    newTab: true,
  });
  screen.container.setAttribute(
    "style",
    "position:absolute; top:80px; left:12px; width:172px; height:40px",
  );
  await screen.getByRole("button", { name: "四つ葉" }).click();
  const menu = screen.getByRole("group", { name: "プレイヤー" });
  await expect.element(menu).toBeVisible();
  const bounds = menu.element().getBoundingClientRect();
  expect(bounds.left).toBeGreaterThanOrEqual(0);
  expect(bounds.right).toBeLessThanOrEqual(375);
  expect(bounds.top).toBeGreaterThan(120);
  expect(bounds.bottom).toBeLessThanOrEqual(548);
});
