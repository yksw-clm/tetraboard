import { commands, page } from "vitest/browser";
import { expect, test } from "vitest";
import { render } from "vitest-browser-svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 画面と同じトークンで確認する。
import "@tetraboard/ui/tokens.css";
import { lobbyGames } from "#lib/lobby/catalog.ts";
import Page from "./+page.svelte";

declare module "vitest/browser" {
  interface BrowserCommands {
    tapButton(name: string): Promise<void>;
  }
}

// WebKit は showModal() が移した焦点にも枠を出す。
test("作成のシートをタップで開いても焦点の枠を出さない", async () => {
  await page.viewport(375, 548);
  await render(Page, {
    data: { account: { state: "none" }, game: lobbyGames[0], rooms: [], availableProviders: [] },
  });
  await commands.tapButton("ルームを作る");
  const dialog = page.getByRole("dialog", { name: "ルームを作る" });
  await expect.element(dialog).toBeVisible();

  const submit = dialog.getByRole("button", { name: "ルームを作る" }).element();
  expect(submit.getBoundingClientRect().bottom).toBeLessThanOrEqual(548);
  const focused = document.activeElement!;
  expect(dialog.element().contains(focused)).toBe(true);
  expect(focused.matches("button, input")).toBe(false);
  expect(getComputedStyle(focused).outlineStyle).toBe("none");
});
