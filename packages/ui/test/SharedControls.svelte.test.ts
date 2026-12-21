import { expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 画面と同じトークンで確認する。
import "../src/tokens.css";
import SharedControlsHarness from "./SharedControlsHarness.svelte";

test("選択肢を押すと値が変わり、無効な選択肢は選べない", async () => {
  const screen = await render(SharedControlsHarness);
  const disabled = screen.getByRole("radio", { name: "なし" });
  await expect.element(disabled).toBeDisabled();
  (disabled.element() as HTMLInputElement).click();
  await expect.element(screen.getByRole("status")).toHaveTextContent("1 / single");
  await screen.getByRole("radio", { name: "5分" }).click();
  await expect.element(screen.getByRole("status")).toHaveTextContent("5 / single");
});

test("セグメントは矢印で選べ、無効な選択肢を飛ばす", async () => {
  const screen = await render(SharedControlsHarness);
  await screen.getByRole("radio", { name: "個人戦" }).click();
  await userEvent.keyboard("{ArrowRight}");
  await expect.element(screen.getByRole("radio", { name: "チーム戦" })).toBeChecked();
  await expect.element(screen.getByRole("status")).toHaveTextContent("1 / team");
  await expect.element(screen.getByRole("radio", { name: "受付終了" })).toBeDisabled();
  await userEvent.keyboard("{ArrowRight}");
  await expect.element(screen.getByRole("radio", { name: "個人戦" })).toBeChecked();
});

test("絞り込みのチェックは選んだときだけ見え、名前には入らない", async () => {
  const screen = await render(SharedControlsHarness);
  const chip = screen.getByRole("button", { name: "募集中", exact: true });
  await expect.element(chip).toHaveTextContent("募集中");
  await chip.click();
  await expect.element(chip).toHaveTextContent("✓ 募集中");
  await expect.element(chip).toHaveAttribute("aria-pressed", "true");
});

test("ボタンは href に応じてリンクになり、緑の帯の色を描く", async () => {
  const screen = await render(SharedControlsHarness);
  const primary = screen.getByRole("link", { name: "参加する" });
  const band = screen.getByRole("button", { name: "友達を呼ぶ" });
  await expect.element(primary).toHaveAttribute("href", "#room");
  await expect.element(primary).toHaveStyle({ backgroundColor: "rgb(185, 236, 133)" });
  await expect.element(band).toHaveStyle({ backgroundColor: "rgba(0, 0, 0, 0)" });
  await expect.element(screen.getByRole("link", { name: "受付終了" })).toBeDisabled();
});

test("メニューは Esc と項目の選択で焦点を戻し、外を押しても閉じる", async () => {
  const screen = await render(SharedControlsHarness);
  const trigger = screen.getByRole("button", { name: "アカウント" });
  const menu = screen.getByRole("group", { name: "アカウントの設定" });
  const item = menu.getByRole("button", { name: "項目を選ぶ" });
  await trigger.click();
  await expect.element(trigger).toHaveAttribute("aria-controls", menu.element().id);
  (item.element() as HTMLElement).focus();
  await userEvent.keyboard("{Escape}");
  await expect.element(menu).not.toBeInTheDocument();
  await expect.element(trigger).toHaveFocus();
  await trigger.click();
  await item.click();
  await expect.element(menu).not.toBeInTheDocument();
  await expect.element(trigger).toHaveFocus();
  await trigger.click();
  await screen.getByRole("button", { name: "メニューの外" }).click();
  await expect.element(menu).not.toBeInTheDocument();
  await expect.element(trigger).toHaveAttribute("aria-expanded", "false");
});
