import { expect, test } from "vitest";
import { render } from "vitest-browser-svelte";
import RecentMatchCard from "./RecentMatchCard.svelte";
import type { RecentMatch } from "./records";

test("再生と人間の相手のページへ独立したリンクを出す", async () => {
  const screen = await render(RecentMatchCard, {
    now: 10,
    match: {
      publicId: "match01",
      rated: false,
      gameId: "four-shogi",
      mode: "singles",
      result: 1,
      endedAt: 0,
      opponents: [
        { seat: 1, kind: "human", name: "四つ葉", accountId: "player01" },
        { seat: 2, kind: "human", name: "旧版の記録の相手" },
        { seat: 3, kind: "cpu", name: "CPU" },
      ],
    },
  });
  await expect
    .element(screen.getByRole("link", { name: "四人将棋" }))
    .toHaveAttribute("href", "/matches/match01");
  await expect
    .element(screen.getByRole("link", { name: "四つ葉" }))
    .toHaveAttribute("href", "/users/player01");
  await expect.element(screen.getByText("CPU", { exact: true })).toBeVisible();
  await expect
    .element(screen.getByRole("link", { name: /旧版の記録の相手|CPU/ }))
    .not.toBeInTheDocument();
});

test.each([
  [{ delta: 14 }, "レート +14"],
  [{ delta: -9 }, "レート −9"],
  [{ delta: 0 }, "レート ±0"],
  [{ placement: 3 }, "認定中 3/5"],
] satisfies [RecentMatch["rating"], string][])(
  "結果とレート %j、ダブルスの味方を表示する",
  async (rating, label) => {
    const screen = await render(RecentMatchCard, {
      now: 0,
      match: {
        publicId: "rated-match",
        rated: true,
        gameId: "four-reversi",
        mode: "doubles",
        result: "win",
        rating,
        endedAt: 0,
        opponents: [{ seat: 1, kind: "human", name: "四つ葉", accountId: "mate01", mate: true }],
      },
    });
    await expect.element(screen.getByText("勝ち", { exact: true })).toBeVisible();
    await expect.element(screen.getByText(label, { exact: true })).toBeVisible();
    await expect.element(screen.getByText("レート戦", { exact: true })).toBeVisible();
    await expect
      .element(screen.getByRole("link", { name: "四つ葉 味方" }))
      .toHaveAttribute("href", "/users/mate01");
    await expect.element(screen.getByText("味方", { exact: true })).toBeVisible();
    const art = screen.container.querySelector(".icon");
    expect(art).toHaveAttribute("aria-hidden", "true");
    await expect.poll(() => art?.querySelector(".art")).not.toBeNull();
    await expect.element(screen.getByRole("group", { name: "盤" })).not.toBeInTheDocument();
  },
);
