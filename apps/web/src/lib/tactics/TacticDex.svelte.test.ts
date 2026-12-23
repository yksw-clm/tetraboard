import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import TacticDex from "./TacticDex.svelte";

test.each([390, 1024])("幅 %d の図鑑で使った戦法の順位と率を読める", async (width) => {
  await page.viewport(width, 664);
  const screen = await render(TacticDex, {
    records: [{ id: "lower-gold", ranks: [1, 1, 0, 1], draws: 0 }],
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
  await expect.element(detail.getByRole("row", { name: /引き分け/ })).not.toBeInTheDocument();
  await detail.getByRole("button", { name: "閉じる" }).click();
  await expect.element(detail).not.toBeInTheDocument();
});

test("全員が同じ順位の局は使った局に入れ、引き分けの行と数を足す", async () => {
  const screen = await render(TacticDex, {
    records: [{ id: "lower-gold", ranks: [1, 0, 0, 0], draws: 1 }],
  });
  const card = screen.getByRole("button", { name: /地下鉄飛車・下段金寄せ/ });
  await expect.element(card.getByText("引き分け 1")).toBeVisible();
  await card.click();
  const detail = page.getByRole("dialog", { name: "地下鉄飛車・下段金寄せ" });
  await expect.element(detail.getByText(/使った局.*2局/)).toBeVisible();
  await expect.element(detail.getByRole("row", { name: "1位 1局 .500" })).toBeVisible();
  await expect.element(detail.getByRole("row", { name: "引き分け 1局 .500" })).toBeVisible();
});
