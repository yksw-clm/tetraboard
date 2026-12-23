import { expect, test } from "vitest";
import { render } from "vitest-browser-svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 画面と同じトークンで確認する。
import "./tokens.css";
import ChoiceGroup from "./ChoiceGroup.svelte";

test("見えないラジオの角の丸みが札と同じになる", async () => {
  // iPhone の Safari はタップの灰色をラジオの形で描く。ラジオの既定の丸み（50%）のままだと楕円になる。
  const screen = await render(ChoiceGroup, {
    name: "main",
    options: ["5分", "10分", "30分"].map((label, value) => ({ label, value })),
    value: 1,
  });

  for (const radio of screen.getByRole("radio").elements()) {
    const chip = getComputedStyle(radio.nextElementSibling!);
    expect(getComputedStyle(radio).borderTopLeftRadius).toBe(chip.borderTopLeftRadius);
  }
});
