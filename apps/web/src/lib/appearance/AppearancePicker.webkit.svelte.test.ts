import { expect, test, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import AppearancePicker from "./AppearancePicker.svelte";
import { createCurrentAppearance, type SendAppearance } from "./current.svelte";

function appearance(premium: boolean, send = vi.fn<SendAppearance>(async () => true)) {
  return createCurrentAppearance(
    { appearance: { shogi: "standard" }, premium, canSave: true },
    { send },
  );
}

test("無料の人には名前の横に Premium の印を出し、押しても選ばない", async () => {
  const send = vi.fn<SendAppearance>(async () => true);
  const screen = await render(AppearancePicker, { current: appearance(false, send) });
  const group = screen.getByRole("radiogroup", { name: "将棋・四人将棋" });
  // 読み上げでも Premium の組だと分かる（名前と印を続けて読む）。
  const dark = group.getByRole("radio", { name: "ダーク Premium" });
  const badge = dark.getByText("Premium", { exact: true });
  await expect.element(badge).toBeVisible();
  expect(badge.element().parentElement).toBe(
    dark.getByText("ダーク", { exact: true }).element().parentElement,
  );
  expect(badge.element().getBoundingClientRect().top).toBeGreaterThanOrEqual(
    dark.element().querySelector("svg")!.getBoundingClientRect().bottom,
  );
  await dark.click();

  await expect.element(dark).toHaveAttribute("aria-checked", "false");
  await expect
    .element(group.getByRole("radio", { name: "標準" }))
    .toHaveAttribute("aria-checked", "true");
  await expect
    .element(screen.getByRole("status"))
    .toHaveTextContent("ダークは Premium の特典です。 Premium について");
  await expect
    .element(screen.getByRole("link", { name: "Premium について" }))
    .toHaveAttribute("href", "/premium");
  expect(send).not.toHaveBeenCalled();
});

test("Premium の人には印を出さず、矢印キーで組を選べる", async () => {
  const send = vi.fn<SendAppearance>(async () => true);
  const screen = await render(AppearancePicker, { current: appearance(true, send) });
  await expect.element(screen.getByText("Premium", { exact: true })).not.toBeInTheDocument();
  const standard = screen.getByRole("radio", { name: "標準" });
  standard
    .element()
    .dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
  await expect
    .element(screen.getByRole("radio", { name: "くっきり" }))
    .toHaveAttribute("aria-checked", "true");
  // 閉じると、待っている保存をすぐ送る。
  screen.unmount();
  expect(send.mock.calls).toEqual([["shogi", "clear"]]);
});
