import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { premiumInfoPath } from "#lib/premium/paths.ts";
import { render } from "vitest-browser-svelte";
import DetailedStatsView from "./DetailedStatsView.svelte";
import StatsPreview from "./StatsPreview.svelte";
import { sampleNow, sampleStats } from "./sample.ts";
// oxlint-disable-next-line import/no-unassigned-import -- 画面と同じトークンを使う。
import "@tetraboard/ui/tokens.css";

test("2 人用と 4 人用で節を出し分け、相手へのリンクを出す", async () => {
  await page.viewport(1024, 768);
  const opponent = { ...sampleStats.opponents[0]!, accountId: "opponent-a" };
  const screen = await render(DetailedStatsView, {
    stats: { ...sampleStats, total: sampleStats.total + 1, opponents: [opponent] },
    now: sampleNow,
  });
  await expect.element(screen.getByRole("heading", { name: "先手と後手" })).toBeVisible();
  await expect.element(screen.getByRole("heading", { name: "勝ち方と負け方" })).toBeVisible();
  await expect.element(screen.getByRole("heading", { name: "よく対局した相手" })).toBeVisible();
  await expect
    .element(screen.getByRole("link", { name: opponent.name }))
    .toHaveAttribute("href", "/users/opponent-a");
  expect(screen.container.querySelectorAll(".tile")).toHaveLength(4);
  await expect.element(screen.getByText("手番が分からない 1 局は数えていません。")).toBeVisible();
  await expect
    .element(screen.getByRole("img", { name: /^今 1759、最高 1837（.+）、最低 1500$/ }))
    .toBeVisible();

  const ranks = [1, 2, 3, 4].map((result) => ({ result, count: result === 1 ? 2 : 1 }));
  const fourStats = {
    ...sampleStats,
    gameId: "four-shogi",
    total: 5,
    averageRank: 2.2,
    results: ranks,
    opponents: [],
    turns: ranks.map(({ result: order }) => ({ order, results: ranks })),
    endings: { kind: "four", eliminated: [] },
  } satisfies import("../detailed-stats.ts").DetailedStats;
  await screen.rerender({ stats: fourStats, now: sampleNow });
  await expect.element(screen.getByRole("heading", { name: "席ごと" })).toBeVisible();
  await expect.element(screen.getByRole("heading", { name: "脱落したとき" })).toBeVisible();
  await expect
    .element(screen.getByRole("heading", { name: "よく対局した相手" }))
    .not.toBeInTheDocument();
  expect(screen.container.querySelectorAll(".tile")).toHaveLength(4);
  await expect.element(screen.getByText("平均順位", { exact: true })).toBeVisible();
  await expect.element(screen.getByText("最長連勝", { exact: true })).not.toBeInTheDocument();

  const south = screen.getByText("南", { exact: true }).last().element();
  expect(south.closest('[aria-hidden="true"]')).toBeNull();
  expect(south).toHaveClass("visually-hidden");
  const seats = screen.getByRole("heading", { name: "席ごと" }).element();
  const elimination = screen.getByRole("heading", { name: "脱落したとき" }).element();
  const chart = screen.getByRole("heading", { name: "レートの推移" }).element();
  expect(seats.closest(".column")).toBe(elimination.closest(".column"));
  expect(seats.closest(".column")).not.toBe(chart.closest(".column"));
  expect(seats.getBoundingClientRect().left).toBeGreaterThan(chart.getBoundingClientRect().left);
  await page.viewport(390, 664);
  expect(seats.getBoundingClientRect().left).toBe(chart.getBoundingClientRect().left);
  expect(seats.getBoundingClientRect().top).toBeGreaterThan(chart.getBoundingClientRect().top);
  await expect.element(screen.getByText("1番手", { exact: true })).toBeVisible();
  await screen.rerender({ stats: { ...fourStats, gameId: "four-reversi" }, now: sampleNow });
  await expect.element(screen.getByText("黒", { exact: true })).toBeVisible();
  await screen.rerender({
    stats: { ...fourStats, rating: { ...fourStats.rating!, points: [] } },
    now: sampleNow,
  });
  expect(screen.getByRole("heading", { name: "席ごと" }).element().closest(".column")).toBe(
    screen.getByRole("heading", { name: "レートの推移" }).element().closest(".column"),
  );
  await screen.rerender({ stats: { ...sampleStats, rating: null }, now: sampleNow });
  expect(screen.container.querySelectorAll(".tile")).toHaveLength(3);
  await expect
    .element(screen.getByRole("heading", { name: "レートの推移" }))
    .not.toBeInTheDocument();
});

test("ぼかしの見本を読み上げと操作から外す", async () => {
  const screen = await render(StatsPreview);
  const preview = screen.container.querySelector<HTMLElement>(".preview");
  expect(preview?.getAttribute("aria-hidden")).toBe("true");
  expect(preview?.inert).toBe(true);
  await expect.element(screen.getByText("画面は見本です。")).toBeVisible();
  expect(preview?.textContent).toContain("1837");
  await expect.element(screen.getByRole("img", { name: /1837/ })).not.toBeInTheDocument();
  await expect
    .element(screen.getByRole("heading", { name: "レートの推移" }))
    .not.toBeInTheDocument();
  await expect
    .element(screen.getByRole("link", { name: "Premium について" }))
    .toHaveAttribute("href", premiumInfoPath);
});
