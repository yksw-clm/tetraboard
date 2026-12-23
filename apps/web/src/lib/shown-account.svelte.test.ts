import { expect, test } from "vitest";
import { render } from "vitest-browser-svelte";
import ShownAccountTestProvider from "./ShownAccountTestProvider.svelte";
import { accountChangedMessage } from "./shown-account";

test("表示している本人の情報がなければヘッダーを付けない", async () => {
  const { component } = await render(ShownAccountTestProvider);
  expect(component.headers()).toEqual({});
  expect(await component.changed()).toBe(accountChangedMessage);
});
