import { testProfile } from "../../../test/profile.ts";
import { page, userEvent } from "vitest/browser";
import { expect, test } from "vitest";
import { render } from "vitest-browser-svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 画面と同じトークンで確認する。
import "@tetraboard/ui/tokens.css";
import type { Account } from "#lib/auth.ts";
import AppHeader from "./AppHeader.svelte";

// WebKit は、スクリプトで移した焦点にも :focus-visible の枠を出す。
const guest = { state: "guest", id: "guest", profile: testProfile("guest") } satisfies Account;

test("ドロワーはタップでは枠を出さず、キーボードで開いたときは閉じるボタンに焦点を置く", async () => {
  await page.viewport(375, 548);
  const screen = await render(AppHeader, { account: guest, pathname: "/" });
  const trigger = screen.getByRole("button", { name: "ナビゲーションを開く" });
  const drawer = page.getByRole("dialog", { name: "ナビゲーション" });
  const close = drawer.getByRole("button", { name: "閉じる" });

  await trigger.click();
  await expect.element(drawer).toBeVisible();
  const focused = document.activeElement;
  expect(drawer.element().contains(focused)).toBe(true);
  expect(focused?.matches("a, button")).toBe(false);
  const panel = drawer.element();
  await close.click();
  await expect.poll(() => panel.isConnected).toBe(false);

  (trigger.element() as HTMLElement).focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(close).toHaveFocus();
});
