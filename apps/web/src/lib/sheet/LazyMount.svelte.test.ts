import { createRawSnippet } from "svelte";
import { expect, test, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import LazyMount from "./LazyMount.svelte";

const children = createRawSnippet<[string]>((value) => ({
  render: () => `<p>${value()}</p>`,
}));

test("読み終わるまで何も表示せず、読めた値を描く", async () => {
  const pending = Promise.withResolvers<string>();
  const screen = await render(LazyMount<string>, { load: () => pending.promise, children });
  expect(screen.container.textContent?.trim()).toBe("");

  pending.resolve("読み込んだ内容");
  await expect.element(screen.getByText("読み込んだ内容")).toBeVisible();
});

test("読めなければ failed を呼ぶ", async () => {
  const failed = vi.fn<() => void>();
  const screen = await render(LazyMount<string>, {
    load: () => Promise.reject(new Error("読み込めません")),
    failed,
    children,
  });

  await expect.poll(() => failed.mock.calls.length).toBe(1);
  expect(screen.container.textContent?.trim()).toBe("");
});
