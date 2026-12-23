import { expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 画面と同じトークンで確認する。
import "@tetraboard/ui/tokens.css";
import { lobbyGames } from "#lib/lobby/catalog.ts";
import Page from "./+page.svelte";

vi.mock("$app/state", () => ({
  page: { url: new URL("/games/four-shogi/rules", location.origin) },
}));

test("見出し・目次・遊ぶリンクを表示し、指定の画面幅に収まる", async () => {
  const screen = await render(Page, {
    data: {
      game: lobbyGames[0],
      account: { state: "none" },
      suspension: null,
      bell: { unread: false },
      availableProviders: [],
    },
  });
  await expect
    .element(screen.getByRole("heading", { level: 1 }))
    .toHaveTextContent("四人将棋のルールと遊び方");
  await expect.element(screen.getByRole("heading", { level: 2, name: "盤と駒" })).toBeVisible();
  const toc = screen.getByRole("navigation", { name: "目次" });
  await expect.element(toc.getByRole("link", { name: "盤と駒" })).toHaveAttribute("href", "#board");
  await expect
    .element(screen.getByRole("link", { name: "四人将棋で遊ぶ" }))
    .toHaveAttribute("href", "/games/four-shogi");
  for (const [width, height] of [
    [390, 664],
    [375, 548],
    [1024, 768],
    [1280, 800],
  ] as const) {
    await page.viewport(width, height);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
    const boards = screen.container.querySelectorAll("#check [data-rules-board]");
    const first = boards[0]!.getBoundingClientRect();
    const second = boards[1]!.getBoundingClientRect();
    const gap = width < 1024 ? second.top - first.bottom : second.left - first.right;
    expect(gap).toBeGreaterThan(0);
  }
});

test("画面のパンくずと同じ構造化データを出す", async () => {
  const screen = await render(Page, {
    data: {
      game: lobbyGames[0],
      account: { state: "none" },
      suspension: null,
      bell: { unread: false },
      availableProviders: [],
    },
  });
  const nav = screen.getByRole("navigation", { name: "パンくず" }).element();
  const game = nav.querySelector("a")!;
  const current = nav.querySelector('[aria-current="page"]')!;
  const script = document.head.querySelector('script[type="application/ld+json"]');
  expect(JSON.parse(script!.textContent!)).toEqual({
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: game.textContent, item: game.href },
      { "@type": "ListItem", position: 2, name: current.textContent, item: game.href + "/rules" },
    ],
  });
});
