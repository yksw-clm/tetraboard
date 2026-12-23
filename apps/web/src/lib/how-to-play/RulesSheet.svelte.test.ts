import { expect, test, vi } from "vitest";
import { render } from "vitest-browser-svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 画面と同じトークンで確認する。
import "@tetraboard/ui/tokens.css";
import { lobbyGame } from "#lib/lobby/catalog.ts";
import HowToPlay from "./HowToPlay.svelte";
import RulesSheet from "./RulesSheet.svelte";

const game = lobbyGame("reversi")!;

test("本文の読み込み中も見出しに焦点が移り、操作できる", async () => {
  const pending = Promise.withResolvers<typeof HowToPlay>();
  const screen = await render(RulesSheet, {
    game,
    close: vi.fn<() => void>(),
    load: () => pending.promise,
  });
  const sheet = screen.getByRole("dialog", { name: "リバーシのルールと遊び方" });

  const heading = sheet.getByRole("heading", { level: 2 });
  const close = sheet.getByRole("button", { name: "閉じる" });
  await expect.element(heading).toHaveFocus();
  await expect.element(close).toBeVisible();
  await expect
    .element(sheet.getByRole("link", { name: "ルールと遊び方を新しいタブで開く" }))
    .toHaveAttribute("href", "/games/reversi/rules");
  const loading = sheet.getByText("読み込み中");
  await expect.element(loading).toBeVisible();
  expect(loading.element().closest('[aria-busy="true"]')).not.toBeNull();
  const headingTop = heading.element().getBoundingClientRect().top;
  const closeTop = close.element().getBoundingClientRect().top;

  pending.resolve(HowToPlay);
  await expect.element(sheet.getByRole("heading", { name: "打てる場所" })).toBeVisible();
  expect(heading.element().getBoundingClientRect().top).toBe(headingTop);
  expect(close.element().getBoundingClientRect().top).toBe(closeTop);
});

test("本文の読み込みに失敗しても、もう一度読むと表示する", async () => {
  const load = vi
    .fn<() => Promise<typeof HowToPlay>>()
    .mockRejectedValueOnce(new Error("読み込みに失敗"))
    .mockResolvedValue(HowToPlay);
  const screen = await render(RulesSheet, { game, close: vi.fn<() => void>(), load });
  const sheet = screen.getByRole("dialog", { name: "リバーシのルールと遊び方" });

  await expect
    .element(sheet.getByRole("alert"))
    .toHaveTextContent("ルールと遊び方を読み込めませんでした。");
  await expect
    .element(sheet.getByRole("link", { name: "ルールと遊び方を新しいタブで開く" }))
    .toBeVisible();
  await sheet.getByRole("button", { name: "もう一度読む" }).click();
  await expect.element(sheet.getByRole("heading", { name: "打てる場所" })).toBeVisible();
  expect(load).toHaveBeenCalledTimes(2);
});

test("教わる入口を渡したシートにだけカードを出す", async () => {
  const fourShogi = lobbyGame("four-shogi")!;
  const screen = await render(RulesSheet, { game: fourShogi, close: () => {} });
  await expect.element(screen.getByText("動かして覚える")).not.toBeInTheDocument();
  await screen.rerender({ tutorial: () => {} });
  await expect.element(screen.getByText("動かして覚える")).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "始める" })).toBeVisible();
});
