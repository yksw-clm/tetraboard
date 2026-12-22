import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 画面と同じトークンで確認する。
import "../src/tokens.css";
import SheetActionsHarness from "./SheetActionsHarness.svelte";

test("背の高いシートを開くと、先頭の余白と下端のボタンが同時に見える", async () => {
  await page.viewport(375, 548);
  const screen = await render(SheetActionsHarness);
  const dialog = screen.getByRole("dialog").element();
  const actions = screen.getByRole("button", { name: "閉じる" }).element().parentElement!;
  expect(dialog.scrollHeight).toBeGreaterThan(dialog.clientHeight);
  expect(dialog.scrollTop).toBe(0);
  expect(actions.getBoundingClientRect().bottom).toBe(dialog.getBoundingClientRect().bottom);
  expect(actions.getBoundingClientRect().bottom).toBeLessThanOrEqual(window.innerHeight);
});

test("シートを下までスクロールすると、区切り線の上下に 12px ずつ余白がある", async () => {
  await page.viewport(375, 548);
  const screen = await render(SheetActionsHarness);
  const dialog = screen.getByRole("dialog").element();
  const button = screen.getByRole("button", { name: "閉じる" }).element();
  const actions = button.parentElement!;
  dialog.scrollTop = dialog.scrollHeight;

  const previousBottom = actions.previousElementSibling!.getBoundingClientRect().bottom;
  const dividerTop = actions.getBoundingClientRect().top;
  const dividerBottom = dividerTop + Number.parseFloat(getComputedStyle(actions).borderTopWidth);
  expect(dividerTop - previousBottom).toBe(12);
  expect(button.getBoundingClientRect().top - dividerBottom).toBe(12);
});
