import { expect, test } from "vitest";
import { render } from "vitest-browser-svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 画面と同じトークンで確認する。
import "./tokens.css";
import Segmented from "./Segmented.svelte";

test("白い札が選んだラジオと同じ位置と幅になる", async () => {
  const screen = await render(Segmented, {
    name: "time",
    options: ["1分", "3分", "5分"].map((label, value) => ({ label, value })),
    value: 1,
  });
  const indicator = screen.container.querySelector(".indicator")!;
  const third = screen.getByRole("radio", { name: "5分" });

  function distance(option: Element) {
    const panel = indicator.getBoundingClientRect();
    const radio = option.getBoundingClientRect();
    return Math.max(
      Math.abs(panel.left - radio.left),
      Math.abs(panel.width - radio.width),
      Math.abs(panel.top - radio.top),
    );
  }

  expect(distance(screen.getByRole("radio", { name: "3分" }).element())).toBeLessThan(1);
  await third.click();
  await expect.poll(() => distance(third.element())).toBeLessThan(1);
});
