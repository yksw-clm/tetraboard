import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 画面と同じトークンで確認する。
import "@tetraboard/ui/tokens.css";
import LobbyAnnouncement from "./LobbyAnnouncement.svelte";

test("スマホで長い題を省略せず折り返す", async () => {
  await page.viewport(390, 664);
  const title = "お知らせの題".repeat(12);
  const screen = await render(LobbyAnnouncement, {
    announcement: { id: "long", kind: "feature", title, date: "2026-02-03" },
  });
  const link = screen.getByRole("link");
  await expect.element(link).toHaveAttribute("href", "/updates/long");
  await expect.element(link.getByText("2/3")).toBeVisible();
  const text = link.getByText(title, { exact: true });
  await expect.element(text).toBeVisible();
  const element = text.element();
  const range = document.createRange();
  range.selectNodeContents(element);
  const lines = [...range.getClientRects()];
  expect(lines.length).toBeGreaterThan(1);
  expect(lines.every((line) => line.top < element.getBoundingClientRect().bottom)).toBe(true);
});
