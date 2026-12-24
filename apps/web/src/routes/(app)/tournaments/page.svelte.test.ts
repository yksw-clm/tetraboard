import { expect, test, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import { playerProfile } from "#lib/profile/players.ts";
import Page from "./+page.svelte";

vi.mock("$app/state", () => ({ page: { url: new URL("https://tetraboard.net/tournaments") } }));

test("大会の詳細とさらに古い大会をリンクで開き、一覧を検索から外す", async () => {
  const screen = await render(Page, {
    data: {
      account: { state: "none" },
      suspension: null,
      bell: { unread: false },
      availableProviders: [],
      now: Date.now(),
      refreshAt: [],
      live: [],
      upcoming: [],
      game: "four-shogi",
      games: ["four-shogi"],
      more: 40,
      history: [
        {
          number: 42,
          title: "旧版の大会",
          date: "2025年12月20日(土)",
          gameId: "four-shogi",
          cancelled: false,
          people: 26,
          winner: { ...playerProfile("winner"), name: "四つ葉" },
          otherWinners: 1,
        },
      ],
    },
  });
  await expect.element(screen.getByText("予定の大会はありません。")).toBeVisible();
  await expect
    .element(screen.getByRole("link", { name: /旧版の大会.*四つ葉.*ほか 1 人/ }))
    .toHaveAttribute("href", "/tournaments/42");
  await expect
    .element(screen.getByRole("link", { name: "もっと見る" }))
    .toHaveAttribute("href", "/tournaments?game=four-shogi&count=40");
  expect(document.head.querySelector('meta[name="robots"]')?.getAttribute("content")).toBe(
    "noindex",
  );
});
