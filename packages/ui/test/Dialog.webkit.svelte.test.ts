import { flushSync } from "svelte";
import { expect, test } from "vitest";
import { render } from "vitest-browser-svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 画面と同じトークンで確認する。
import "../src/tokens.css";
import DialogHarness from "./DialogHarness.svelte";

// 動きの途中は、CI の WebKit ではフレームが進まず再現できない（ADR 0065 の決定 5）。
// そこで、開閉の動きが途中で置く値（幕の濃さ、最前面の本体の transform）を決め打ちで置き、
// WebKit がそれをどう描くかを確かめる。
async function open(placement: "center" | "bottom" | "left") {
  const screen = await render(DialogHarness, { duration: "0ms", placement });
  const toggle = screen.getByRole("button", { name: "表示を切り替える" }).element() as HTMLElement;
  flushSync(() => toggle.click());
  return screen.getByRole("dialog", { name: "確認" }).element() as HTMLDialogElement;
}

test("幕は本体に置いた --backdrop-opacity の濃さで描く", async () => {
  const dialog = await open("center");
  expect(Number(getComputedStyle(dialog, "::backdrop").opacity)).toBe(1);
  dialog.style.setProperty("--backdrop-opacity", "0.5");
  expect(Number(getComputedStyle(dialog, "::backdrop").opacity)).toBe(0.5);
});

test("最前面の本体に途中の transform を当てると、その位置と大きさで描く", async () => {
  const sheet = await open("bottom");
  const rest = sheet.getBoundingClientRect();
  sheet.style.transform = "translateY(50%)";
  const moved = sheet.getBoundingClientRect();
  expect(moved.top - rest.top).toBeCloseTo(rest.height / 2, 0);
  sheet.style.transform = "scale(0.96)";
  expect(sheet.getBoundingClientRect().width).toBeCloseTo(rest.width * 0.96, 0);
});

test("左のダイアログは左端に付き、画面いっぱいの高さで描く", async () => {
  const drawer = await open("left");
  const box = drawer.getBoundingClientRect();
  expect(box.left).toBe(0);
  expect(box.top).toBe(0);
  expect(box.height).toBe(window.innerHeight);
});

test("WebKit でも、閉じきると開く前の要素へ焦点を戻す", async () => {
  const screen = await render(DialogHarness, { duration: "0ms", placement: "bottom" });
  const toggle = screen.getByRole("button", { name: "表示を切り替える" });
  (toggle.element() as HTMLElement).focus();
  flushSync(() => (toggle.element() as HTMLElement).click());
  const panel = screen.getByRole("dialog", { name: "確認" });
  await panel.getByRole("button", { name: "閉じる" }).click();
  await expect.poll(() => panel.query()).toBeNull();
  await expect.element(toggle).toHaveFocus();
});
