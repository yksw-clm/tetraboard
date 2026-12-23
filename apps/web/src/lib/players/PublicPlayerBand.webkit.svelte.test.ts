import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 画面と同じトークンで確認する。
import "@tetraboard/ui/tokens.css";
import { autoAvatar } from "#lib/profile/avatars.ts";
import PublicPlayerBand from "./PublicPlayerBand.svelte";

test("390px と 1280px のカバー帯で全角10文字の名前とボタンが収まる", async () => {
  await page.viewport(390, 664);
  const name = "明日の対局もよろしく";
  const screen = await render(PublicPlayerBand, {
    player: {
      name,
      avatar: { kind: "preset", id: autoAvatar(name) },
      handle: "mikan",
      guest: false,
    },
    createdAt: Date.UTC(2026, 11, 22),
    total: 3,
    own: true,
    canonicalUrl: "https://example.com/users/@mikan",
    cover: "cover-test",
  });
  const image = screen.container.querySelector<HTMLImageElement>("img[fetchpriority=high]")!;
  image.src = document.createElement("canvas").toDataURL();
  await expect.poll(() => image.getBoundingClientRect().height).toBe(196);

  for (const [width, height, bandHeight] of [
    [390, 664, 196],
    [1280, 800, 300],
  ] as const) {
    await page.viewport(width, height);
    await expect.poll(() => image.getBoundingClientRect().height).toBe(bandHeight);
    const band = image.getBoundingClientRect();
    const range = document.createRange();
    const heading = screen.getByRole("heading", { name });
    range.selectNodeContents(heading.getByText(name).element());
    const title = range.getBoundingClientRect();
    expect(title.left).toBeGreaterThan(band.left);
    expect(title.right).toBeLessThan(band.right);
    expect(title.bottom).toBeLessThan(band.bottom);

    for (const action of [
      screen.getByRole("button", { name: "共有" }),
      screen.getByRole("link", { name: "マイページへ" }),
    ]) {
      const button = action.element().getBoundingClientRect();
      expect(button.top).toBeGreaterThan(band.top);
      expect(button.right).toBeLessThan(band.right);
      expect(button.bottom + 4).toBeLessThan(title.top);
    }
  }
});
