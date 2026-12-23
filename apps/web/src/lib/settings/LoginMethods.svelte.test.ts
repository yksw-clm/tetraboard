import { createRawSnippet, type ComponentProps } from "svelte";
import { expect, test } from "vitest";
import { render } from "vitest-browser-svelte";
import LoginMethods from "./LoginMethods.svelte";

test("各ログイン方法の行に手段・接続状態・最後の一つかを渡す", async () => {
  type Action = NonNullable<ComponentProps<typeof LoginMethods>["action"]>;
  const action: Action = createRawSnippet((getRow) => ({
    render: () => {
      const { provider, linked, last } = getRow();
      return `<button>${provider} ${linked} ${last}</button>`;
    },
  }));
  const screen = await render(LoginMethods, { linked: ["google"], action });
  const rows = screen.getByRole("list").getByRole("listitem");
  await expect.element(rows.nth(0).getByRole("button", { name: "google true true" })).toBeVisible();
  await expect
    .element(rows.nth(1).getByRole("button", { name: "discord false false" }))
    .toBeVisible();
  await expect.element(rows.nth(2).getByRole("button", { name: "x false false" })).toBeVisible();
});
