import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 本番と同じ色と寸法で確かめる。
import "@tetraboard/ui/tokens.css";
import { playerProfile } from "#lib/profile/players.ts";
import Standings from "./Standings.svelte";
import type { StandingRow } from "./display.ts";

function row(key: string, rank: number, name: string): StandingRow {
  return {
    key,
    rank,
    player: { ...playerProfile(key), name },
    units: 120 - rank * 12,
    games: 3,
    firsts: 1,
    knockouts: 7,
    rankSum: 6,
  };
}
const first = { ...row("first", 1, "一番"), previousWinner: true };
const second = row("second", 2, "二番");
const own = { ...row("own", 3, "三番"), own: true };

test("四人将棋は狭い幅で行を開き、広い幅で撃破・平均順位を列に出す", async () => {
  await page.viewport(390, 664);
  const screen = await render(Standings, { rows: [first, own], gameId: "four-shogi" });
  await expect.element(screen.getByRole("columnheader", { name: "1位" })).toBeVisible();
  await expect.element(screen.getByRole("columnheader", { name: "撃破" })).not.toBeInTheDocument();
  await expect.element(screen.getByText("前回優勝")).toBeVisible();
  const ownRow = screen.getByRole("row", { name: /三番/ });
  await expect.element(ownRow).toHaveAttribute("aria-current", "true");
  await expect.element(ownRow).toHaveClass("own");
  const open = screen.getByRole("button", { name: "一番の成績を開く" });
  await expect.element(open).toHaveAttribute("aria-expanded", "false");
  await open.click();
  await expect
    .element(screen.getByRole("button", { name: "一番の成績を閉じる" }))
    .toHaveAttribute("aria-expanded", "true");
  await expect.element(screen.getByRole("cell", { name: "撃破 7・平均順位 2.00位" })).toBeVisible();
  await expect
    .element(
      screen.getByText(
        "点の多い順。同じ点なら撃破の多い順、それも同じなら平均順位（1 局ごとの順位の平均）の高い順。",
      ),
    )
    .toBeVisible();
  await page.viewport(1280, 800);
  await expect.element(screen.getByRole("columnheader", { name: "撃破" })).toBeVisible();
  await expect.element(screen.getByRole("columnheader", { name: "平均順位" })).toBeVisible();
  await expect.element(screen.getByRole("button")).not.toBeInTheDocument();
});

test("四人リバーシは平均順位だけを開き、上限の外の本人と全員を見る操作を出す", async () => {
  await page.viewport(390, 664);
  const screen = await render(Standings, {
    rows: [first, second, own],
    gameId: "four-reversi",
    limit: 1,
  });
  await expect.element(screen.getByText("二番")).not.toBeInTheDocument();
  await expect.element(screen.getByText("…")).toBeVisible();
  await expect
    .element(screen.getByRole("row", { name: /三番/ }))
    .toHaveAttribute("aria-current", "true");
  await screen.getByRole("button", { name: "一番の成績を開く" }).click();
  await expect.element(screen.getByRole("cell", { name: "平均順位 2.00位" })).toBeVisible();
  await expect.element(screen.getByText(/撃破/)).not.toBeInTheDocument();
  await screen.getByRole("button", { name: "全員を見る（3人）" }).click();
  await expect.element(screen.getByText("二番")).toBeVisible();
  await expect.element(screen.getByText("…")).not.toBeInTheDocument();
  await page.viewport(1280, 800);
  await expect.element(screen.getByRole("columnheader", { name: "撃破" })).not.toBeInTheDocument();
  await expect.element(screen.getByRole("columnheader", { name: "平均順位" })).toBeVisible();
});

test("旧版では順位・名前・局・点だけを表示する", async () => {
  await page.viewport(1280, 800);
  const screen = await render(Standings, {
    rows: [{ ...first, firsts: undefined, knockouts: undefined, rankSum: undefined }],
    gameId: "four-shogi",
  });
  await expect.element(screen.getByRole("columnheader")).toHaveLength(4);
  await expect.element(screen.getByRole("button")).not.toBeInTheDocument();
});
