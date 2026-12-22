import { flushSync } from "svelte";
import { expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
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
  expect(getComputedStyle(document.body).position).toBe("fixed");
  await expect.poll(() => partiallyVisible(dialog), { interval: 10 }).toBe(true);
  await expect.poll(() => dialog.isConnected).toBe(false);
  expect(getComputedStyle(document.body).position).not.toBe("fixed");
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

test("非モーダルは閉じる途中から後ろを押せ、Esc でもう一度閉じない", async () => {
  const screen = await render(DialogHarness, { modal: false, placement: "bottom" });
  const toggle = screen.getByRole("button", { name: "表示を切り替える" }).element() as HTMLElement;
  flushSync(() => toggle.click());
  const dialog = screen.getByRole("dialog", { name: "確認" }).element() as HTMLDialogElement;
  await expect.poll(() => opacity(dialog)).toBe(1);
  const box = toggle.getBoundingClientRect();
  const center = () => document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
  expect(center()).not.toBe(toggle);

  // 呼ぶ側の閉じる関数を 1 度だけ呼び、外したあとも閉じる動きの間は要素が残る。
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  flushSync();
  expect(dialog.isConnected).toBe(true);
  window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
  expect(screen.container.querySelector("output")?.textContent).toBe("1");
  expect(center()).toBe(toggle);
  await expect.poll(() => dialog.isConnected).toBe(false);
});

test("本番のビルドが縮めた時間（.28s）でも開閉し、閉じたあとに消える", async () => {
  const screen = await render(DialogHarness, { duration: ".28s" });
  const toggle = screen.getByRole("button", { name: "表示を切り替える" }).element() as HTMLElement;
  flushSync(() => toggle.click());
  const dialog = screen.getByRole("dialog", { name: "確認" }).element() as HTMLDialogElement;
  await expect.poll(() => partiallyVisible(dialog), { interval: 10 }).toBe(true);
  await expect.poll(() => opacity(dialog)).toBe(1);
  flushSync(() => toggle.click());
  await expect.poll(() => dialog.isConnected).toBe(false);
});

test("時間のトークンが読めなくても、動かさずに開閉して最前面に残らない", async () => {
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  const screen = await render(DialogHarness, { duration: "slow" });
  const toggle = screen.getByRole("button", { name: "表示を切り替える" }).element() as HTMLElement;
  flushSync(() => toggle.click());
  const dialog = screen.getByRole("dialog", { name: "確認" }).element();
  flushSync(() => toggle.click());
  await expect.poll(() => dialog.isConnected).toBe(false);
  expect(error).toHaveBeenCalled();
  error.mockRestore();
});

test("左のダイアログは幕を押すと閉じる", async () => {
  const screen = await render(DialogHarness, { duration: "0ms", placement: "left" });
  await screen.getByRole("button", { name: "表示を切り替える" }).click();
  const drawer = screen.getByRole("dialog", { name: "確認" });
  const dialog = drawer.element();
  const { right } = dialog.getBoundingClientRect();
  await page
    .elementLocator(dialog)
    .click({ position: { x: Math.ceil(right) + 1, y: 5 }, force: true });
  await expect.element(drawer).not.toBeInTheDocument();
  await expect.element(screen.getByRole("status")).toHaveTextContent("1");
});

test.each([true, false])("busy のときは幕や Esc で閉じない（modal: %s）", async (modal) => {
  const screen = await render(DialogHarness, { duration: "0ms", modal, busy: true });
  await screen.getByRole("button", { name: "表示を切り替える" }).click();
  const panel = screen.getByRole("dialog");
  const backdrop = modal ? panel.element() : screen.container.querySelector(".scrim")!;
  await page.elementLocator(backdrop).click({ position: { x: 1, y: modal ? -5 : 1 }, force: true });
  await expect.element(screen.getByRole("status")).toHaveTextContent("0");
  await userEvent.keyboard("{Escape}");
  await expect.element(panel).toBeVisible();
  await expect.element(screen.getByRole("status")).toHaveTextContent("0");
});

test("入力中はマウスで幕を一度押すと焦点が外れ、もう一度押すと閉じる", async () => {
  const screen = await render(DialogHarness, {
    duration: "0ms",
    placement: "bottom",
    tall: true,
  });
  await screen.getByRole("button", { name: "表示を切り替える" }).click();
  const panel = screen.getByRole("dialog");
  const input = screen.getByRole("textbox");
  const dialog = panel.element();
  await input.fill("書きかけ");
  await expect.element(input).toHaveFocus();
  const pressBackdrop = () =>
    page.elementLocator(dialog).click({
      position: { x: 2, y: -5 },
      force: true,
    });
  await pressBackdrop();
  await expect.element(input).not.toHaveFocus();
  await expect.element(input).toHaveValue("書きかけ");
  await expect.element(panel).toBeVisible();
  await pressBackdrop();
  await expect.element(panel).not.toBeInTheDocument();
});

test("履歴を移動するとドロワーの閉じる動きを待たずに固定を解く", async () => {
  const spacer = document.createElement("div");
  spacer.style.height = "300vh";
  document.body.append(spacer);
  const screen = await render(DialogHarness, { placement: "left" });
  const toggle = screen.getByRole("button", { name: "表示を切り替える" });
  const scrollRestoration = history.scrollRestoration;
  history.scrollRestoration = "manual";
  try {
    history.pushState(history.state, "", "#dialog-history-test");
    window.scrollTo(0, 120);
    flushSync(() => (toggle.element() as HTMLElement).click());
    expect(getComputedStyle(document.body).position).toBe("fixed");

    const sourcePosition = new Promise<number>((resolve) => {
      window.addEventListener(
        "popstate",
        () => {
          const position = window.scrollY;
          // ルーターと同じ順序で、移動元を読み取ってから移動先の位置を適用する。
          window.scrollTo(0, 240);
          resolve(position);
        },
        { once: true },
      );
    });
    history.back();
    expect(await sourcePosition).toBe(120);
    expect(getComputedStyle(document.body).position).not.toBe("fixed");
    await expect.element(screen.getByRole("dialog")).toBeVisible();
    flushSync(() => (toggle.element() as HTMLElement).click());
    await expect.element(screen.getByRole("dialog")).not.toBeInTheDocument();
    expect(window.scrollY).toBe(240);
  } finally {
    history.scrollRestoration = scrollRestoration;
    spacer.remove();
    window.scrollTo(0, 0);
  }
});

test("ドロワーのリンクを押すとナビゲーションのリスナーより先に固定を解く", async () => {
  const screen = await render(DialogHarness, { placement: "left", href: "#移動先" });
  const toggle = screen.getByRole("button", { name: "表示を切り替える" });
  flushSync(() => (toggle.element() as HTMLElement).click());
  expect(getComputedStyle(document.body).position).toBe("fixed");
  const link = screen.getByRole("link", { name: "移動" }).element();
  link.addEventListener(
    "click",
    (event) => {
      expect(getComputedStyle(document.body).position).not.toBe("fixed");
      event.preventDefault();
    },
    { once: true },
  );
  (link as HTMLElement).click();

  expect(getComputedStyle(document.body).position).not.toBe("fixed");
  await expect.element(screen.getByRole("dialog")).toBeVisible();
});

test("モーダルでルートのスクロールバーが消えてもページの幅は変わらない", async () => {
  const style = document.createElement("style");
  style.textContent = "html::-webkit-scrollbar { width: 23px; }";
  document.head.append(style);
  const spacer = document.createElement("div");
  spacer.style.height = "300vh";
  document.body.append(spacer);
  const screen = await render(DialogHarness, { duration: "0ms" });
  try {
    const width = document.body.getBoundingClientRect().width;
    await screen.getByRole("button", { name: "表示を切り替える" }).click();
    expect(getComputedStyle(document.body).position).toBe("fixed");
    expect(document.body.getBoundingClientRect().width).toBe(width);
    await screen.getByRole("button", { name: "閉じる" }).click();
    expect(document.body.getBoundingClientRect().width).toBe(width);
  } finally {
    style.remove();
    spacer.remove();
  }
});
