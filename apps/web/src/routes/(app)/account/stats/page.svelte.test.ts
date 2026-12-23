import { expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { lobbyGames } from "#lib/lobby/catalog.ts";
import { sampleNow, sampleStats } from "#lib/mypage/stats/sample.ts";
import StatsPage from "./+page.svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 画面と同じトークンを使う。
import "@tetraboard/ui/tokens.css";

const goto = vi.hoisted(() =>
  vi.fn<typeof import("$app/navigation").goto>().mockResolvedValue(undefined),
);
vi.mock("$app/navigation", () => ({ goto }));
const parent = {
  account: { state: "none" },
  suspension: null,
  bell: { unread: false },
  availableProviders: [],
} as const;

test("選んだゲームを表示し、期間を変えてもスクロールとフォーカスを保つ", async () => {
  await page.viewport(390, 664);
  const screen = await render(StatsPage, {
    data: {
      ...parent,
      bell: { unread: false },
      availableProviders: [],
      access: "stats",
      stats: sampleStats,
      games: lobbyGames,
      now: sampleNow,
    },
  });
  const current = screen.getByRole("link", { name: "リバーシ", exact: true });
  await expect.element(current).toHaveAttribute("aria-current", "page");
  const chip = current.element().getBoundingClientRect();
  const nav = screen.getByRole("navigation", { name: "ゲーム" }).element().getBoundingClientRect();
  expect(chip.left).toBeGreaterThanOrEqual(nav.left);
  expect(chip.right).toBeLessThanOrEqual(nav.right);
  await expect
    .element(screen.getByRole("link", { name: "マイページ" }))
    .toHaveAttribute("href", "/account");
  await expect.element(screen.getByRole("group", { name: "モード" })).not.toBeInTheDocument();
  await screen.getByRole("radio", { name: "1年" }).click();
  expect(goto).toHaveBeenCalledWith("/account/stats?game=reversi&period=year", {
    replace: true,
    reset: false,
  });
  expect(document.title).toBe("詳しい戦績 | TetraBoard");
  expect(document.head.querySelector('meta[name="robots"]')?.getAttribute("content")).toBe(
    "noindex",
  );
});

test("入口ではゲームと期間の切り替えを出さない", async () => {
  const screen = await render(StatsPage, {
    data: { ...parent, availableProviders: [], access: "entry" },
  });
  await expect.element(screen.getByRole("link", { name: "Premium について" })).toBeVisible();
  await expect.element(screen.getByRole("navigation", { name: "ゲーム" })).not.toBeInTheDocument();
  await expect.element(screen.getByRole("group", { name: "期間" })).not.toBeInTheDocument();
});
