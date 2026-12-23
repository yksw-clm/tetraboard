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
  // 画像を読む前の緑の地でも、カバーと同じ高さと並びで確かめる。
  const image = screen.container.querySelector<HTMLImageElement>("img[fetchpriority=high]")!;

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

test("カバーなしの金色の枠と長い名前の横で、ひとことが帯に収まる", async () => {
  await page.viewport(390, 664);
  const name = "明日の対局もよろしく";
  const message = "Ｗ".repeat(30);
  const screen = await render(PublicPlayerBand, {
    player: {
      name,
      avatar: { kind: "preset", id: autoAvatar(name) },
      handle: "mikan",
      guest: false,
      premium: true,
    },
    createdAt: null,
    total: 0,
    own: false,
    canonicalUrl: "https://example.com/users/@mikan",
  });
  const note = screen.getByText(message, { exact: true });
  await screen.rerender({ message });
  await expect.element(note).toBeVisible();
  const band = note.element().closest(".band")!;
  expect(band.querySelector(".premium")).not.toBeNull();
  const bounds = band.getBoundingClientRect();
  const range = document.createRange();
  for (const node of [note.element(), screen.getByText(name, { exact: true }).element()]) {
    range.selectNodeContents(node);
    const text = range.getBoundingClientRect();
    expect(text.left).toBeGreaterThan(bounds.left);
    expect(text.right).toBeLessThan(bounds.right);
    expect(text.bottom).toBeLessThan(bounds.bottom);
  }
});
