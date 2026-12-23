import { expect, test } from "vitest";
import { render } from "vitest-browser-svelte";
import ErrorPage from "./ErrorPage.svelte";

test("エラーの種類に応じた見出しとロビーへのリンクを出す", async () => {
  const screen = await render(ErrorPage, { status: 404 });
  await expect
    .element(screen.getByRole("heading", { name: "ページが見つかりません" }))
    .toBeVisible();
  await expect.element(screen.getByRole("link", { name: "ロビーへ" })).toHaveAttribute("href", "/");
  await screen.rerender({ status: 410 });
  await expect
    .element(screen.getByRole("heading", { name: "このページはなくなりました" }))
    .toBeVisible();
  await expect.element(screen.getByRole("link", { name: "ロビーへ" })).toHaveAttribute("href", "/");
  await screen.rerender({ status: 500 });
  await expect.element(screen.getByRole("heading", { name: "問題が起きました" })).toBeVisible();
});

test("閉じたルームの公開棋譜とロビーへ案内する", async () => {
  const screen = await render(ErrorPage, {
    status: 404,
    roomNotFound: true,
    matchPublicId: "0123456789",
  });
  await expect.element(screen.getByRole("heading", { name: "対局は終わりました" })).toBeVisible();
  await expect
    .element(screen.getByText("ルームは閉じました。棋譜で結果と手順を見られます。"))
    .toBeVisible();
  await expect
    .element(screen.getByRole("link", { name: "棋譜を見る" }))
    .toHaveAttribute("href", "/matches/0123456789");
  await expect.element(screen.getByRole("link", { name: "ロビーへ" })).toHaveAttribute("href", "/");
});
