import { expect, test, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import Page from "./+page.svelte";

vi.mock("$app/state", () => ({ page: { url: new URL("https://tetraboard.net/tournaments/49") } }));

test("開催前は時計、開始までの時間、点の決まりを出す", async () => {
  const screen = await render(Page, {
    data: {
      account: { state: "none" },
      suspension: null,
      bell: { unread: false },
      availableProviders: [],
      version: "current",
      TournamentPlay: null,
      entryClosesAt: null,
      suspended: false,
      next: null,
      push: false,
      vapidPublicKey: null,
      boardTopic: 12,
      event: {
        number: 49,
        title: "第49回 四人将棋大会",
        gameId: "four-shogi",
        kind: "weekly",
        status: "upcoming",
        date: "12月26日(土)",
        start: "20:00",
        end: "22:00",
        lastStart: "21:55",
        clock: "5分・切れ負け",
        countdown: "あと 2日 4時間",
      },
    },
  });
  await expect.element(screen.getByRole("heading", { name: "第49回 四人将棋大会" })).toBeVisible();
  await expect.element(screen.getByText("5分・切れ負け", { exact: false })).toBeVisible();
  await expect.element(screen.getByText("あと 2日 4時間")).toBeVisible();
  await expect.element(screen.getByRole("heading", { name: "点の決まり" })).toBeVisible();
  await expect
    .element(screen.getByText("21:55 までに始まった対局は", { exact: false }))
    .toBeVisible();
  await expect.element(screen.getByRole("button")).not.toBeInTheDocument();
  await expect
    .element(screen.getByRole("link", { name: "大会の話題へ ›" }))
    .toHaveAttribute("href", "/board/12");
  expect(
    document.head.querySelector('meta[property="og:image"]')?.getAttribute("content"),
  ).toContain("/ogp/four-shogi.jpg");
});
