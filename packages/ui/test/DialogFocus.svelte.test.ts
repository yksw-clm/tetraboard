import { expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 画面と同じトークンで確認する。
import "../src/tokens.css";
import FocusHarness from "./FocusHarness.svelte";

const accent = "rgb(31, 122, 58)";

for (const sheet of [false, true]) {
  test(`${sheet ? "シート" : "ダイアログ"}の中の枠は、入れ物が白に上書きしていても緑で描く`, async () => {
    const screen = await render(FocusHarness, { sheet });
    const save = screen.getByRole("button", { name: "保存する" });
    await userEvent.click(screen.getByRole("textbox", { name: "名前" }));
    await userEvent.tab();
    await expect.element(save).toHaveFocus();
    const style = getComputedStyle(save.element());
    expect(style.outlineStyle).toBe("solid");
    expect(style.outlineColor).toBe(accent);
  });
}
