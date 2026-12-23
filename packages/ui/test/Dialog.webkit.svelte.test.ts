import { flushSync } from "svelte";
import { expect, test, vi } from "vitest";
import { page } from "vitest/browser";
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

test.each(["bottom", "center", "left"] as const)(
  "%s の高さと位置は visualViewport の resize と scroll に追う",
  async (placement) => {
    await page.viewport(390, 664);
    const visual = Object.assign(new EventTarget(), { height: 664, offsetTop: 0, scale: 1 });
    vi.stubGlobal("visualViewport", visual);
    try {
      const screen = await render(DialogHarness, { duration: "0ms", placement, tall: true });
      await screen.getByRole("button", { name: "表示を切り替える" }).click();
      const dialog = screen.getByRole("dialog").element();
      const input = screen.getByRole("textbox").element() as HTMLInputElement;
      input.focus({ preventScroll: true });
      visual.height = 310;
      visual.dispatchEvent(new Event("resize"));
      await expect.poll(() => dialog.getBoundingClientRect().bottom).toBeLessThanOrEqual(310);
      expect(dialog.getBoundingClientRect().height).toBeLessThanOrEqual(310);
      expect(input.getBoundingClientRect().bottom).toBeLessThan(311);

      visual.offsetTop = 75;
      visual.dispatchEvent(new Event("scroll"));
      await expect.poll(() => dialog.getBoundingClientRect().top).toBeGreaterThanOrEqual(75);
      const box = dialog.getBoundingClientRect();
      expect(box.bottom).toBeLessThanOrEqual(385);
      expect(placement === "center" || Math.abs(box.bottom - 385) < 1).toBe(true);
      expect(getComputedStyle(dialog, "::backdrop").backgroundSize).toContain(
        placement === "bottom" ? "100% 279px" : "auto",
      );

      visual.scale = 1.2;
      visual.dispatchEvent(new Event("resize"));
      await expect.poll(() => dialog.getAttribute("style")).not.toContain("--viewport-height");
    } finally {
      vi.unstubAllGlobals();
    }
  },
);

test("重なったモーダルの最後が閉じるとページの位置が戻る", async () => {
  const spacer = document.createElement("div");
  spacer.style.height = "300vh";
  document.body.append(spacer);
  const first = await render(DialogHarness, { duration: "0ms" });
  const second = await render(DialogHarness, { duration: "0ms" });
  const toggle = (screen: typeof first) =>
    flushSync(() => screen.container.querySelector("button")!.click());
  try {
    window.scrollTo(0, 120);
    expect(window.scrollY).toBe(120);
    toggle(first);
    toggle(second);
    window.scrollTo(0, 400);
    expect(window.scrollY).toBe(0);
    expect(document.body.getBoundingClientRect().top).toBeCloseTo(-120);
    await second.unmount();
    expect(getComputedStyle(document.body).position).toBe("fixed");
    toggle(first);
    await expect.poll(() => window.scrollY).toBe(120);
    await first.unmount();
  } finally {
    spacer.remove();
    window.scrollTo(0, 0);
  }
});

test("非モーダルのシートでも後ろは動かず、シートの中だけが動き、外のリンクで固定を解く", async () => {
  await page.viewport(390, 664);
  const spacer = document.createElement("div");
  spacer.style.height = "300vh";
  const link = document.createElement("a");
  link.href = "#outside";
  link.textContent = "外へ";
  spacer.prepend(link);
  document.body.append(spacer);
  try {
    window.scrollTo(0, 40);
    const screen = await render(DialogHarness, {
      duration: "0ms",
      modal: false,
      placement: "bottom",
      tall: true,
      actions: true,
    });
    flushSync(() => screen.container.querySelector("button")!.click());
    const dialog = screen.getByRole("dialog").element() as HTMLDialogElement;
    expect(dialog.matches(":modal")).toBe(false);
    window.scrollTo(0, 400);
    expect(window.scrollY).toBe(0);
    expect(document.body.getBoundingClientRect().top).toBeCloseTo(-40);
    expect(getComputedStyle(document.documentElement).overscrollBehaviorY).toBe("none");
    expect(dialog.scrollHeight).toBeGreaterThan(dialog.clientHeight);
    dialog.scrollTop = 50;
    expect(dialog.scrollTop).toBe(50);
    // 上の帯のような、幕の外に残したリンクで移るときは、閉じる前に固定を解く。
    link.click();
    expect(document.documentElement.classList).not.toContain("dialog-scroll-locked");
    await screen.unmount();
  } finally {
    spacer.remove();
    window.scrollTo(0, 0);
    history.replaceState(null, "", location.pathname + location.search);
  }
});

test.each([true, false])(
  "幕を押すと閉じる設定が %s のとき、外から外への押下だけを扱う",
  async (dismissOnBackdrop) => {
    const screen = await render(DialogHarness, { duration: "0ms", dismissOnBackdrop });
    await screen.getByRole("button", { name: "表示を切り替える" }).click();
    const panel = screen.getByRole("dialog", { name: "確認" });
    const dialog = panel.element();
    const { left, top } = dialog.getBoundingClientRect();
    const pointer = (type: string, x: number, y: number) =>
      dialog.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          isPrimary: true,
          pointerId: 1,
          clientX: x,
          clientY: y,
        }),
      );
    const press = (x: number, y: number) => {
      pointer("pointerdown", x, y);
      pointer("pointerup", 0, 0);
      dialog.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    };
    press(left + 1, top + 1);
    await expect.element(panel).toBeVisible();
    press(0, 0);
    await expect
      .element(screen.getByRole("status"))
      .toHaveTextContent(dismissOnBackdrop ? "1" : "0");
  },
);
