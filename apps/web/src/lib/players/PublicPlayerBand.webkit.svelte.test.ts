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

test("長い名前と金色の枠があっても、共有とその他の操作が同じ高さで並ぶ", async () => {
  await page.viewport(390, 664);
  const name = "明日の対局もよろしく";
  const screen = await render(PublicPlayerBand, {
    player: {
      name,
      avatar: { kind: "preset", id: autoAvatar(name) },
      handle: "mikan",
      guest: false,
      premium: true,
    },
    playerId: "report-player",
    viewerMember: true,
    message: "対局募集中",
    createdAt: null,
    total: 0,
    own: false,
    canonicalUrl: "https://example.com/users/@mikan",
  });
  const share = screen.getByRole("button", { name: "共有" });
  const more = screen.getByRole("button", { name: "その他の操作" });
  for (const cover of [null, "cover-test"]) {
    await screen.rerender({ cover });
    await expect.element(more).toHaveAttribute("aria-haspopup", "menu");
    const a = share.element().getBoundingClientRect();
    const b = more.element().getBoundingClientRect();
    expect(b.top).toBe(a.top);
    expect(b.height).toBe(a.height);
    expect(b.width).toBeGreaterThanOrEqual(44);
    expect(b.left).toBeGreaterThan(a.right);
    expect(b.right).toBeLessThan(390);
    expect(getComputedStyle(more.element(), "::after").top).toBe("-4px");
    await more.click();
    const report = screen.getByRole("menuitem", { name: "通報する" });
    await expect.element(report).toBeVisible();
    const menu = report.element().getBoundingClientRect();
    expect(menu.left).toBeGreaterThan(0);
    expect(menu.right).toBeLessThan(390);
    await report.click();
    const dialog = screen.getByRole("dialog", { name: "プレイヤーを通報" });
    await expect.element(dialog.getByText("「対局募集中」")).toBeVisible();
    await dialog.getByRole("button", { name: "閉じる" }).click();
    await expect.element(dialog).not.toBeInTheDocument();
  }
  await screen.rerender({ own: true });
  await expect.element(more).not.toBeInTheDocument();
  await screen.rerender({ own: false, viewerMember: false });
  await expect.element(more).not.toBeInTheDocument();
});
