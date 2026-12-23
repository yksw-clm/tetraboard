// oxlint-disable-next-line import/no-unassigned-import -- 実際のシートと同じ余白と文字サイズを使う。
import "@tetraboard/ui/tokens.css";
import { page } from "vitest/browser";
import { expect, test, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import AppearanceDialog from "./AppearanceDialog.svelte";
import AppearancePicker from "./AppearancePicker.svelte";
import { createCurrentAppearance, type SendAppearance } from "./current.svelte";

function appearance(premium: boolean, send = vi.fn<SendAppearance>(async () => true)) {
  return createCurrentAppearance(
    {
      appearance: { shogi: "standard", reversi: "standard", gomoku: "standard" },
      premium,
      canSave: true,
    },
    { send },
  );
}

test("無料の人には名前の横に Premium の札を出し、押しても選ばない", async () => {
  const send = vi.fn<SendAppearance>(async () => true);
  const screen = await render(AppearancePicker, {
    current: appearance(false, send),
    families: ["shogi"],
  });
  const group = screen.getByRole("radiogroup", { name: "将棋・四人将棋" });
  // 読み上げでも Premium の組だと分かる（名前と印を続けて読む）。
  const dark = group.getByRole("radio", { name: "ダーク Premium" });
  const badge = dark.getByText("Premium", { exact: true });
  await expect.element(badge).toBeVisible();
  expect(badge.element().parentElement).toBe(
    dark.getByText("ダーク", { exact: true }).element().closest(".caption"),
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
  const screen = await render(AppearancePicker, {
    current: appearance(true, send),
    families: ["shogi"],
  });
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

test.each([390, 375])("幅 %ipx で石の組が 4 つ横に並び、名前が枠に入る", async (width) => {
  await page.viewport(width, 664);
  const send = vi.fn<SendAppearance>(async () => true);
  const screen = await render(AppearanceDialog, {
    current: appearance(false, send),
    family: "reversi",
    close: () => {},
  });
  const group = screen.getByRole("radiogroup", { name: "リバーシ・四人リバーシ" });
  const radios = group.getByRole("radio");
  await expect.element(radios).toHaveLength(4);
  const row = radios.elements()[0]!.getBoundingClientRect().top;
  for (const [index, name] of ["標準", "くっきり", "ウォールナット", "スレート"].entries()) {
    const radio = radios.elements()[index]!;
    const label = group.getByText(name, { exact: true }).element();
    const range = document.createRange();
    range.selectNodeContents(label);
    expect(radio.getBoundingClientRect().top).toBe(row);
    await expect
      .poll(() => range.getBoundingClientRect().width)
      .toBeLessThanOrEqual(radio.querySelector(".caption")!.getBoundingClientRect().width);
    expect(range.getClientRects()).toHaveLength(1);
    expect(label.textContent?.trim()).toBe(name);
    expect(getComputedStyle(label).textOverflow).toBe("clip");
  }

  const walnut = group.getByRole("radio", { name: "ウォールナット Premium" });
  await walnut.click();
  await expect.element(walnut).toHaveAttribute("aria-checked", "false");
  await expect
    .element(screen.getByRole("status"))
    .toHaveTextContent("ウォールナットは Premium の特典です。 Premium について");
  screen.unmount();
  expect(send).not.toHaveBeenCalled();
});
