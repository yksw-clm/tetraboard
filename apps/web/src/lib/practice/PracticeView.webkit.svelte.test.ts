import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { lobbyGame } from "#lib/lobby/catalog.ts";
import type { PracticeGame } from "./match";
import { rules as fourShogi } from "./rules/four-shogi";
import PracticeView from "./PracticeView.svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 実際のレイアウトと同じトークンを使う。
import "@tetraboard/ui/tokens.css";

const rules = fourShogi as unknown as PracticeGame;

const props = { game: lobbyGame("four-shogi")!, rules, player: { name: "ゲスト" } };
afterEach(() => localStorage.removeItem("tetraboard:tutorial:four-shogi"));

test.each([
  [375, 548],
  [390, 664],
])(
  "%ix%i で教わる間は帯と盤の位置・大きさを保つ",
  async (width, height) => {
    await page.viewport(width, height);
    const screen = await render(PracticeView, props);
    const skip = screen.getByRole("button", { name: "飛ばす" });
    await expect.element(skip).toBeVisible();
    const rect = (selector: string) =>
      screen.container.querySelector(selector)!.getBoundingClientRect();
    const layout = () => {
      const band = rect(".status");
      const board = rect("[data-room-board]");
      return [band.height, board.x, board.y, board.width, board.height];
    };
    const initial = layout();
    expect(initial[0]).toBe(92);
    const names = [
      ...screen.container.querySelectorAll<HTMLElement>("[data-room-card] .name .label"),
    ];
    expect(names.map((label) => label.textContent?.trim()).toSorted()).toEqual([
      "CPU",
      "CPU",
      "CPU",
      "ゲスト",
    ]);
    for (const label of names) {
      const text = document.createRange();
      text.selectNodeContents(label);
      expect(text.getBoundingClientRect().width).toBeLessThanOrEqual(
        label.parentElement!.clientWidth + 0.5,
      );
    }

    const press = (square: string) =>
      screen.getByRole("button", { name: new RegExp(`^${square}( |$)`) }).click();
    await press("D8");
    await press("D7");
    await expect.element(screen.getByText(/^その手は/)).toBeVisible();
    expect(layout()).toEqual(initial);
    await press("E7");
    await expect.element(screen.getByText(/^点が、その駒/)).toBeVisible();
    await press("E6");
    const next = screen.getByRole("button", { name: "次へ" });
    await expect.element(next).toBeVisible();
    expect(layout()).toEqual(initial);

    await next.click();
    await press("H6");
    await press("H5");
    await next.click();
    await press("H6");
    await press("I6");
    await expect.element(screen.getByText(/^東は脱落しました/)).toBeVisible();
    await press("E6");
    await press("E5");
    await expect.element(screen.getByRole("button", { name: "対局を始める" })).toBeVisible();
    await expect.element(skip).not.toBeInTheDocument();
    expect(layout()).toEqual(initial);
  },
  15_000,
);

test("1280×800 の帯は 88px で、棋譜の欄に案内を出す", async () => {
  await page.viewport(1280, 800);
  const screen = await render(PracticeView, props);
  await expect.element(screen.getByText("駒を動かす")).toBeVisible();
  expect(screen.container.querySelector(".status")!.getBoundingClientRect().height).toBe(88);
  await expect
    .element(screen.getByText("練習の対局を始めると、ここに手の一覧が出ます"))
    .toBeVisible();
});
