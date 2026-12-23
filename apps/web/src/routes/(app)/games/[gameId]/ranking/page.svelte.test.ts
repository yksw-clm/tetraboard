import { expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 本番と同じ色と寸法で確かめる。
import "@tetraboard/ui/tokens.css";
import { lobbyGames } from "#lib/lobby/catalog.ts";
import { playerProfile } from "#lib/profile/players.ts";
import type { PageProps } from "./$types";
import { goto } from "$app/navigation";
import Page from "./+page.svelte";

vi.mock("$app/navigation", () => ({ goto: vi.fn<typeof goto>().mockResolvedValue(undefined) }));

const game = lobbyGames[0];
const first = {
  accountId: "first",
  rank: 1,
  value: 18,
  player: { ...playerProfile("first"), name: "四つ葉", handle: "clover" },
};
const second = {
  accountId: "with space",
  rank: 2,
  value: 15,
  player: { ...playerProfile("with space"), name: "ゆうぐれ盤面研究会・四人将棋支部長" },
};
const outside = {
  accountId: "outside",
  rank: 148,
  value: 3,
  player: { ...playerProfile("outside"), name: "表の外の人" },
  next: { rank: 146, gap: 1 },
};

function rankingPage(data: Partial<PageProps["data"]> = {}) {
  return render(Page, {
    data: {
      game,
      month: "2026-12",
      type: "wins",
      period: "month",
      top: [first, second],
      viewer: null,
      accountId: null,
      account: { state: "none" },
      suspension: null,
      bell: { unread: false },
      availableProviders: [],
      ...data,
    } as PageProps["data"],
  });
}

test("圏外の本人を札で示し、ゲームと種類と期間をリンクで選ぶ", async () => {
  await page.viewport(375, 548);
  const screen = await rankingPage({
    type: "matches",
    period: "all",
    viewer: outside,
    accountId: "outside",
  });
  const own = screen.getByRole("region", { name: "自分の順位" });
  await expect.element(own.getByText("表の外の人")).toBeVisible();
  await expect.element(own.getByText("あと1局で146位")).toBeVisible();
  const table = screen.getByRole("table", { name: "上位100人" });
  await expect.element(table.getByText("表の外の人")).not.toBeInTheDocument();
  expect(
    own.element().compareDocumentPosition(table.element()) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  await expect.element(screen.getByRole("heading", { name: "全期間の対局数" })).toBeVisible();
  await expect
    .element(screen.getByRole("link", { name: "撃破数" }))
    .toHaveAttribute("href", "/games/four-shogi/ranking?type=knockouts&period=all");
  await expect
    .element(screen.getByRole("link", { name: "今月" }))
    .toHaveAttribute("href", "/games/four-shogi/ranking?type=matches&period=month");
  await screen.getByRole("link", { name: "今月" }).click();
  expect(goto).toHaveBeenCalledWith(expect.stringContaining("?type=matches&period=month"), {
    replace: true,
    reset: false,
  });
  await screen.getByRole("button", { name: game.name }).click();
  const games = screen.getByRole("dialog", { name: "ゲームを選ぶ" }).getByRole("navigation");
  await expect
    .element(games.getByRole("link", { name: game.name }))
    .toHaveAttribute("aria-current", "page");
  await expect
    .element(games.getByRole("link", { name: "五目並べ", exact: true }))
    .toHaveAttribute("href", "/games/gomoku/ranking?type=matches&period=all");
  await expect.element(games.getByRole("link")).toHaveLength(6);
  expect(document.title).toBe("四人将棋のランキング | TetraBoard");
  expect(document.head.querySelector('meta[name="robots"]')?.getAttribute("content")).toBe(
    "noindex",
  );
});

test("圏内の本人は札と表の背景で示す。名前を省略せず @ID を表示しない", async () => {
  await page.viewport(390, 664);
  const screen = await rankingPage({ viewer: { ...first, next: null }, accountId: "first" });
  const own = screen.getByRole("region", { name: "自分の順位" });
  await expect.element(own.getByText("いちばん上です")).toBeVisible();
  const table = screen.getByRole("table");
  const firstRow = table.getByRole("row", { name: /四つ葉/ });
  await expect.element(firstRow).toHaveClass("own");
  await expect.element(firstRow).toHaveAttribute("aria-current", "true");
  await expect.element(firstRow.getByText("@clover")).not.toBeInTheDocument();
  const secondRow = table.getByRole("row", { name: /ゆうぐれ盤面研究会・四人将棋支部長/ });
  await expect.element(secondRow).not.toHaveClass("own");
  await expect.element(secondRow.getByRole("link")).toHaveAttribute("href", "/users/with%20space");
  const heightDifference =
    secondRow.element().getBoundingClientRect().height -
    firstRow.element().getBoundingClientRect().height;
  expect(Math.abs(heightDifference)).toBeLessThanOrEqual(1);
  await expect.element(screen.getByText("あなた")).not.toBeInTheDocument();
});

test("認定中は札に局数を出し、レートには期間を出さない", async () => {
  const screen = await rankingPage({ type: "rating", viewer: { placement: 2 } });
  await expect.element(screen.getByText("認定中 2/5局")).toBeVisible();
  await expect.element(screen.getByRole("navigation", { name: "期間" })).not.toBeInTheDocument();
});

test("レートのないゲームで本人に記録がない場合の案内を出す", async () => {
  const screen = await rankingPage({
    game: lobbyGames[2],
    viewer: { ...outside, rank: null, value: 0, next: null },
  });
  const own = screen.getByRole("region", { name: "自分の順位" });
  await expect.element(own.getByText("今月はまだ勝利していません")).toBeVisible();
  await expect.element(own.getByText("1回勝利すると載ります")).toBeVisible();
  await expect
    .element(screen.getByRole("navigation", { name: "ランキングの種類" }).getByRole("link"))
    .toHaveLength(2);
});

test("今月に載る人がいなければ全期間へのリンクを出す", async () => {
  const screen = await rankingPage({ top: [] });
  await expect.element(screen.getByText("今月はまだ、だれも載っていません。")).toBeVisible();
  await expect
    .element(screen.getByRole("link", { name: "全期間のランキングを見る ›" }))
    .toHaveAttribute("href", "/games/four-shogi/ranking?type=wins&period=all");
  await expect.element(screen.getByRole("table")).not.toBeInTheDocument();
});
