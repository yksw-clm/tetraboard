import { page } from "vitest/browser";
import { expect, test } from "vitest";
import { render } from "vitest-browser-svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 画面と同じトークンで確認する。
import "@tetraboard/ui/tokens.css";
import Page from "./+page.svelte";

// WebKit は showModal() が移した焦点にも枠を出す。
test("作成のシートをクリックで開いても焦点の枠を出さない", async () => {
  await page.viewport(375, 548);
  const screen = await render(Page, {
    data: { account: { state: "none" }, previous: null, availableProviders: [] },
  });
  await screen.getByRole("button", { name: /四人将棋/ }).click();
  const dialog = page.getByRole("dialog", { name: "ルームを作る" });
  await expect.element(dialog).toBeVisible();

  const focused = document.activeElement!;
  expect(dialog.element().contains(focused)).toBe(true);
  expect(focused.matches("button, input")).toBe(false);
  expect(getComputedStyle(focused).outlineStyle).toBe("none");
});
