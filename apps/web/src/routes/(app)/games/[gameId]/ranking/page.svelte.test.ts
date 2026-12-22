import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 本番と同じ色と寸法で確かめる。
import "@tetraboard/ui/tokens.css";
import { lobbyGames } from "#lib/lobby/catalog.ts";
import { playerProfile } from "#lib/profile/players.ts";
import type { Ranking, RankingEntry } from "#lib/server/rating/ranking.ts";
import Page from "./+page.svelte";

const game = lobbyGames[0];
const first: RankingEntry = {
  accountId: "first",
  rank: 1,
  rating: 12345,
  player: { ...playerProfile("first"), name: "四つ葉", handle: "clover" },
};
const second: RankingEntry = {
  accountId: "with space",
  rank: 2,
  rating: 1999,
  player: { ...playerProfile("with space"), name: "ふたば" },
};
const outside: RankingEntry = {
  accountId: "outside",
  rank: 100,
  rating: 1735,
  player: { ...playerProfile("outside"), name: "表の外の人" },
};

function rankingPage(
  viewer: Ranking["viewer"],
  top = [first, second],
  openGames = lobbyGames.slice(0, 2),
) {
  return render(Page, {
    data: {
      game,
      openGames,
      top,
      viewer,
      account: { state: "none" },
      suspension: null,
      availableProviders: [],
    },
  });
}

test("上位100人の外の本人を一覧の上で強調し、開いたゲームへリンクする", async () => {
  const screen = await rankingPage(outside);
  const games = screen.getByRole("navigation", { name: "ゲーム" });
  const current = games.getByRole("link", { name: game.name });
  await expect.element(current).toHaveAttribute("aria-current", "page");
  await expect
    .element(games.getByRole("link", { name: "四人リバーシ" }))
    .toHaveAttribute("href", "/games/four-reversi/ranking");
  await expect.element(games.getByRole("link")).toHaveLength(2);
  const list = screen.getByRole("list", { name: "上位100人" });
  const own = screen.getByRole("link", { name: /表の外の人/ });
  await expect.element(own).toHaveClass("own");
  await expect.element(own).toHaveAttribute("aria-current", "true");
  await expect.element(own).toHaveAttribute("href", "/users/outside");
  await expect.element(list.getByRole("link", { name: /表の外の人/ })).not.toBeInTheDocument();
  expect(
    own.element().compareDocumentPosition(list.element()) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  await expect.element(screen.getByText("認定の5局を終えた人の上位100人です。")).toBeVisible();
  expect(document.title).toBe("四人将棋のレートランキング | TetraBoard");
  expect(document.head.querySelector('meta[name="robots"]')?.getAttribute("content")).toBe(
    "noindex",
  );
  expect(
    document.head.querySelector('meta[property="og:image"]')?.getAttribute("content"),
  ).toContain("/ogp/four-shogi.jpg");
});

test("一覧にいる本人はその行だけを強調し、開いたゲームが一つなら切り替えを出さない", async () => {
  const screen = await rankingPage(first, [first, second], [game]);
  const own = screen.getByRole("list").getByRole("link", { name: /四つ葉/ });
  await expect.element(own).toHaveClass("own");
  await expect.element(own).toHaveAttribute("aria-current", "true");
  await expect.element(screen.getByRole("link", { name: /四つ葉/ })).toHaveLength(1);
  await expect.element(screen.getByRole("link", { name: /ふたば/ })).not.toHaveClass("own");
  await expect
    .element(screen.getByRole("link", { name: /ふたば/ }))
    .not.toHaveAttribute("aria-current");
  await expect.element(screen.getByRole("navigation", { name: "ゲーム" })).not.toBeInTheDocument();
  await expect.element(screen.getByText("あなた")).not.toBeInTheDocument();
});

test("認定中は局数と認定に必要な局数を出す", async () => {
  const screen = await rankingPage({ placement: 2 });
  await expect.element(screen.getByText("認定中 2/5局。5局で載ります。")).toBeVisible();
  await expect.element(screen.getByRole("list").getByRole("listitem")).toHaveLength(2);
});

test("本人の行がなくても上位を表示し、@ID のない行は同じ高さでリンクする", async () => {
  await page.viewport(390, 664);
  const screen = await rankingPage(null);
  const withHandle = screen.getByRole("link", { name: /四つ葉/ });
  const withoutHandle = screen.getByRole("link", { name: /ふたば/ });
  await expect.element(withHandle.getByText("@clover")).toBeVisible();
  await expect.element(withoutHandle.getByText(/@/)).not.toBeInTheDocument();
  await expect.element(withoutHandle).toHaveAttribute("href", "/users/with%20space");
  await expect.element(withHandle).not.toHaveClass("own");
  await expect.element(withoutHandle).not.toHaveClass("own");
  await expect.element(screen.getByText(/^認定中/)).not.toBeInTheDocument();
  expect(withoutHandle.element().getBoundingClientRect().height).toBe(
    withHandle.element().getBoundingClientRect().height,
  );
});

test("載る人がいなければ空の案内を出す", async () => {
  const screen = await rankingPage(null, []);
  await expect.element(screen.getByText("まだ載っている人はいません。")).toBeVisible();
  await expect.element(screen.getByRole("list")).not.toBeInTheDocument();
});
