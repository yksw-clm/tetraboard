import { flushSync } from "svelte";
import { expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 画面と同じトークンで確認する。
import "../src/tokens.css";
import DialogHarness from "./DialogHarness.svelte";
import FocusHarness from "./FocusHarness.svelte";

const accent = "rgb(31, 122, 58)";

for (const sheet of [false, true]) {
  test(`${sheet ? "シート" : "ダイアログ"}の中の枠は、入れ物が白に上書きしていても緑で描く`, async () => {
    const screen = await render(FocusHarness, { sheet });
    const heading = screen.getByRole("heading");
    await expect.element(heading).toHaveFocus();
    expect(getComputedStyle(heading.element()).outlineStyle).toBe("none");
    const save = screen.getByRole("button", { name: "保存する" });
    await userEvent.tab();
    await userEvent.tab();
    await expect.element(save).toHaveFocus();
    const style = getComputedStyle(save.element());
    expect(style.outlineStyle).toBe("solid");
    expect(style.outlineColor).toBe(accent);
  });
}

test("閉じる途中で開き直すとブラウザが最初に選んだ場所へ焦点を戻す", async () => {
  const screen = await render(DialogHarness, { duration: "500ms" });
  const toggle = screen.getByRole("button", { name: "表示を切り替える" }).element() as HTMLElement;
  flushSync(() => toggle.click());
  const panel = screen.getByRole("dialog", { name: "確認" });
  const initial = panel.getByRole("button", { name: "閉じる" });
  const other = panel.getByRole("button", { name: "別の操作" }).element() as HTMLElement;
  await expect.element(initial).toHaveFocus();
  await expect.poll(() => getComputedStyle(panel.element()).opacity).toBe("1");
  other.focus();
  flushSync(() => toggle.click());
  const dialog = panel.element();
  expect(dialog.isConnected).toBe(true);
  expect(document.activeElement).toBe(other);
  flushSync(() => toggle.click());
  await expect.element(initial).toHaveFocus();
});

// シート（bottom）は Dialog.webkit.svelte.test.ts で確かめる。
for (const placement of ["center"] as const) {
  test(`閉じる動きが終わると、開く前の要素へ焦点を戻す（${placement}）`, async () => {
    const screen = await render(DialogHarness, { duration: "120ms", placement });
    const toggle = screen.getByRole("button", { name: "表示を切り替える" });
    (toggle.element() as HTMLElement).focus();
    flushSync(() => (toggle.element() as HTMLElement).click());
    const panel = screen.getByRole("dialog", { name: "確認" });
    await expect.element(panel.getByRole("button", { name: "閉じる" })).toHaveFocus();
    await panel.getByRole("button", { name: "閉じる" }).click();
    await expect.poll(() => panel.query()).toBeNull();
    await expect.element(toggle).toHaveFocus();
  });
}
