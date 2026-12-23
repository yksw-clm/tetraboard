import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import TacticDex from "./TacticDex.svelte";

test.each([390, 1024])("幅 %d の図鑑で使った戦法の順位と率を読める", async (width) => {
  await page.viewport(width, 664);
  const screen = await render(TacticDex, {
    records: [{ id: "lower-gold", ranks: [1, 1, 0, 1] }],
  });
  await expect.element(screen.getByRole("heading", { name: "戦法図鑑 1/16" })).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "???" })).toHaveLength(15);
  await expect.element(screen.getByRole("button", { name: "???" }).first()).toBeDisabled();
  await expect.element(screen.getByText("天守閣玉")).not.toBeInTheDocument();
  await screen.getByRole("button", { name: /地下鉄飛車・下段金寄せ/ }).click();
  const detail = page.getByRole("dialog", { name: "地下鉄飛車・下段金寄せ" });
  await expect.element(detail.getByText(/使った局.*3局/)).toBeVisible();
  await expect.element(detail.getByRole("row", { name: "1位 1局 .333" })).toBeVisible();
  await expect.element(detail.getByRole("row", { name: "3位 0局 .000" })).toBeVisible();
  await detail.getByRole("button", { name: "閉じる" }).click();
  await expect.element(detail).not.toBeInTheDocument();
});
