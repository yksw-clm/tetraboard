// oxlint-disable-next-line import/no-unassigned-import -- 実際のシートと同じ余白と文字サイズを使う。
import "@tetraboard/ui/tokens.css";
import { expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import AppearanceDialog from "./AppearanceDialog.svelte";
import AppearancePicker from "./AppearancePicker.svelte";
import { createCurrentAppearance } from "./current.svelte";

function props() {
  return {
    family: "reversi" as const,
    current: createCurrentAppearance({
      appearance: { shogi: "standard", reversi: "standard", gomoku: "standard" },
      premium: false,
      canSave: true,
    }),
    close: vi.fn<() => void>(),
  };
}

test.each([375, 390])("幅 %ipx では読み込み中も枠を表示し、一覧と高さが近い", async (width) => {
  await page.viewport(width, 664);
  const pending = Promise.withResolvers<typeof AppearancePicker>();
  const screen = await render(AppearanceDialog, { ...props(), load: () => pending.promise });
  const dialog = screen.getByRole("dialog", { name: "盤と石の見た目" });
  const loading = dialog.getByText("読み込み中");
  await expect.element(loading).toBeVisible();
  expect(loading.element().closest('[aria-busy="true"]')).not.toBeNull();
  await expect.element(dialog.getByRole("button", { name: "閉じる" })).toBeVisible();
  const loadingHeight = dialog.element().getBoundingClientRect().height;

  pending.resolve(AppearancePicker);
  await expect.element(dialog.getByRole("radio")).toHaveLength(4);
  const loadedHeight = dialog.element().getBoundingClientRect().height;
  expect(
    Math.abs(loadedHeight - loadingHeight),
    `読み込み中 ${loadingHeight}px、一覧 ${loadedHeight}px`,
  ).toBeLessThanOrEqual(24);
});

test("一覧の読み込みに失敗したら、もう一度読める", async () => {
  const load = vi
    .fn<() => Promise<typeof AppearancePicker>>()
    .mockRejectedValueOnce(new Error("読み込みに失敗"))
    .mockResolvedValue(AppearancePicker);
  const screen = await render(AppearanceDialog, { ...props(), load });
  const dialog = screen.getByRole("dialog", { name: "盤と石の見た目" });
  await expect
    .element(dialog.getByRole("alert"))
    .toHaveTextContent("見た目の一覧を読み込めませんでした。");
  await dialog.getByRole("button", { name: "もう一度読む" }).click();
  await expect
    .element(dialog.getByRole("radiogroup", { name: "リバーシ・四人リバーシ" }))
    .toBeVisible();
  expect(load).toHaveBeenCalledTimes(2);
});
