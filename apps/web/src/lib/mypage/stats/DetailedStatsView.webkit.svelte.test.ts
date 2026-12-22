import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import DetailedStatsView from "./DetailedStatsView.svelte";
import { sampleNow, sampleStats } from "./sample.ts";
// oxlint-disable-next-line import/no-unassigned-import -- 画面と同じトークンを使う。
import "@tetraboard/ui/tokens.css";

test("枠の高さをそろえ、長い名前と戦績が相手の行に収まる", async () => {
  const name = "ReversiPlayerWithAnExtraLongName".repeat(3);
  for (const [width, height] of [
    [390, 664],
    [1280, 800],
  ] as const) {
    await page.viewport(width, height);
    const screen = await render(DetailedStatsView, {
      stats: {
        ...sampleStats,
        total: 3,
        rating: { ...sampleStats.rating!, placement: 3 },
        opponents: [{ ...sampleStats.opponents[0]!, name, accountId: "opponent" }],
      },
      now: sampleNow,
    });
    const link = screen.getByRole("link", { name, exact: true });
    await expect.element(link).toBeVisible();
    const tiles = [...screen.container.querySelectorAll(".tile")].map((node) =>
      node.getBoundingClientRect(),
    );
    expect(tiles).toHaveLength(4);
    expect(new Set(tiles.map((tile) => tile.height)).size).toBe(1);
    const row = link.element().closest("li")!.getBoundingClientRect();
    expect(row.right).toBeLessThanOrEqual(width);
    const range = document.createRange();
    range.selectNodeContents(link.element());
    for (const rect of range.getClientRects()) expect(rect.right).toBeLessThanOrEqual(row.right);
    screen.unmount();
  }
});
