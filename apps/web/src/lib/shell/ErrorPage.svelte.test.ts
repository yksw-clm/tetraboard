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
