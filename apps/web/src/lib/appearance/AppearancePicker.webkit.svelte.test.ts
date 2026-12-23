import { afterEach, expect, test, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import AppearancePicker from "./AppearancePicker.svelte";
import { createCurrentAppearance } from "./current.svelte";

afterEach(() => vi.unstubAllGlobals());

function appearance(premium: boolean) {
  return createCurrentAppearance({ appearance: { shogi: "standard" }, premium, canSave: true });
}

test("無料の人には名前の横に Premium の印を出し、押しても選ばない", async () => {
  const fetch = vi.fn<typeof globalThis.fetch>();
  vi.stubGlobal("fetch", fetch);
  const screen = await render(AppearancePicker, { current: appearance(false) });
  const group = screen.getByRole("radiogroup", { name: "将棋・四人将棋" });
  const dark = group.getByRole("radio", { name: "ダーク" });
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
  expect(fetch).not.toHaveBeenCalled();
});

test("Premium の人には印を出さず、矢印キーで組を選べる", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof globalThis.fetch>(async () => new Response(null, { status: 204 })),
  );
  const screen = await render(AppearancePicker, { current: appearance(true) });
  await expect.element(screen.getByText("Premium", { exact: true })).not.toBeInTheDocument();
  const standard = screen.getByRole("radio", { name: "標準" });
  standard
    .element()
    .dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
  await expect
    .element(screen.getByRole("radio", { name: "くっきり" }))
    .toHaveAttribute("aria-checked", "true");
});
