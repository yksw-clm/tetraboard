import { createRawSnippet } from "svelte";
import { expect, test } from "vitest";
import { render } from "vitest-browser-svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 画面と同じトークンで確認する。
import "./tokens.css";
import Tabs from "./Tabs.svelte";

test("下線が選んだタブの幅にそろい、別のタブの下へ移る", async () => {
  const panel = createRawSnippet(() => ({ render: () => "<p>中身</p>" }));
  const screen = await render(Tabs, {
    label: "情報",
    tabs: ["チャット", "棋譜", "設定"].map((label) => ({ label, panel })),
    selected: 1,
  });
  const indicator = screen.container.querySelector(".indicator")!;
  const record = screen.getByRole("tab", { name: "棋譜" }).element();
  const settings = screen.getByRole("tab", { name: "設定" });

  function distance(tab: Element) {
    const underline = indicator.getBoundingClientRect();
    const button = tab.getBoundingClientRect();
    return Math.max(
      Math.abs(underline.left - button.left),
      Math.abs(underline.width - button.width),
      Math.abs(underline.bottom - button.bottom),
    );
  }

  expect(distance(record)).toBeLessThan(0.5);
  await settings.click();
  await expect.poll(() => distance(settings.element())).toBeLessThan(0.5);
});
