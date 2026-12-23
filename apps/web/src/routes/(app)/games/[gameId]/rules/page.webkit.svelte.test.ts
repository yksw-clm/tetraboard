import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 画面と同じトークンで確認する。
import "@tetraboard/ui/tokens.css";
import { lobbyGames } from "#lib/lobby/catalog.ts";
import Page from "./+page.svelte";

test("375×548 で札と順番の番号が盤の図の枠に収まり、横スクロールしない", async () => {
  await page.viewport(375, 548);
  const screen = await render(Page, {
    data: {
      game: lobbyGames[0],
      account: { state: "none" },
      suspension: null,
      bell: { unread: false },
      availableProviders: [],
    },
  });
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(375);
  const figures = screen.container.querySelectorAll<HTMLElement>(
    "[data-rules-board]:has([data-rules-seat])",
  );
  expect(figures).toHaveLength(5);
  expect(screen.container.querySelectorAll("[data-rules-order]")).toHaveLength(4);
  for (const figure of figures) {
    const frame = figure.getBoundingClientRect();
    for (const element of figure.querySelectorAll("[data-rules-seat], [data-rules-order]")) {
      const badge = element.getBoundingClientRect();
      expect(badge.width).toBeGreaterThan(0);
      expect(badge.left).toBeGreaterThanOrEqual(frame.left);
      expect(badge.right).toBeLessThanOrEqual(frame.right);
      expect(badge.top).toBeGreaterThanOrEqual(frame.top);
      expect(badge.bottom).toBeLessThanOrEqual(frame.bottom);
    }
  }
});
