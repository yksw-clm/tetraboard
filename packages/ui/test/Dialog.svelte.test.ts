import { flushSync } from "svelte";
import { expect, test } from "vitest";
import { render } from "vitest-browser-svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 画面と同じトークンで確認する。
import "../src/tokens.css";
import DialogHarness from "./DialogHarness.svelte";

function opacity(dialog: HTMLDialogElement, pseudo?: string) {
  return Number(getComputedStyle(dialog, pseudo).opacity);
}

function partiallyVisible(dialog: HTMLDialogElement) {
  const panel = opacity(dialog);
  const backdrop = opacity(dialog, "::backdrop");
  return panel > 0 && panel < 1 && backdrop > 0 && backdrop < 1;
}

test("本体と幕が現れ、呼ぶ側が外しても消える動きが終わるまで最前面に残る", async () => {
  const screen = await render(DialogHarness);
  const toggle = screen.getByRole("button", { name: "表示を切り替える" }).element() as HTMLElement;
  flushSync(() => toggle.click());
  const dialog = screen.getByRole("dialog", { name: "確認" }).element() as HTMLDialogElement;

  await expect.poll(() => partiallyVisible(dialog), { interval: 10 }).toBe(true);
  await expect.poll(() => opacity(dialog)).toBe(1);
  await expect.poll(() => opacity(dialog, "::backdrop")).toBe(1);

  flushSync(() => toggle.click());
  expect(dialog.isConnected).toBe(true);
  expect(dialog.matches(":modal")).toBe(true);
  expect(dialog.inert).toBe(true);
  await expect.poll(() => partiallyVisible(dialog), { interval: 10 }).toBe(true);
  await expect.poll(() => dialog.isConnected).toBe(false);
});

test("動きの時間が 0 なら呼ぶ側が外した直後に消える", async () => {
  const screen = await render(DialogHarness, { duration: "0ms" });
  const toggle = screen.getByRole("button", { name: "表示を切り替える" }).element() as HTMLElement;
  flushSync(() => toggle.click());
  const dialog = screen.getByRole("dialog", { name: "確認" }).element();
  flushSync(() => toggle.click());
  await Promise.resolve();
  expect(dialog.isConnected).toBe(false);
});
