import Avatar from "@tetraboard/ui/Avatar";
import { expect, test } from "vitest";
import { render } from "vitest-browser-svelte";

test("画像が読めないときは用意した絵柄を使う", async () => {
  const fallback = "/avatars/v1/black-stone.webp";
  const screen = await render(Avatar, {
    image: "data:text/plain,missing",
    fallback,
  });
  await expect
    .poll(() => screen.container.querySelector("img")?.getAttribute("src"))
    .toBe(fallback);
});
