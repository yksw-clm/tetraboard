import { testProfile } from "../../../test/profile.ts";
import { expect, test } from "vitest";
import { render } from "vitest-browser-svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 画面と同じトークンで確認する。
import "@tetraboard/ui/tokens.css";
import type { Account } from "#lib/auth.ts";
import Mypage from "./Mypage.svelte";

const now = Date.UTC(2026, 11, 1);
const empty = { createdAt: null, total: 0, standings: [], recent: { matches: [], before: null } };

test("本人なし、ゲスト、ログイン中のプロフィールを出す", async () => {
  const screen = await render(Mypage, {
    account: { state: "none" } as Account,
    mypage: empty,
    now,
  });
  await expect
    .element(screen.getByRole("link", { name: "ログイン", exact: true }))
    .toHaveAttribute("href", "/login");
  await expect
    .element(screen.getByText("ログインすると、ほかの端末でも記録を続けられます。"))
    .toBeVisible();
  await expect.element(screen.getByRole("link", { name: "ロビーへ" })).toHaveLength(2);

  await screen.rerender({
    account: { state: "guest", id: "guest", profile: testProfile("guest") },
    mypage: { ...empty, createdAt: now },
  });
  await expect.element(screen.getByRole("heading", { name: "ゲストuest" })).toBeVisible();
  await expect.element(screen.getByText("ゲストで遊んでいます")).toBeVisible();
  await expect.element(screen.getByText("2026年12月から ・ 0局")).toBeVisible();
  await expect
    .element(screen.getByRole("link", { name: "ログインして記録を残す" }))
    .toHaveAttribute("href", "/login");
  await expect
    .element(screen.getByRole("button", { name: "四人将棋", exact: true }))
    .toHaveAttribute("aria-pressed", "true");

  await screen.rerender({
    account: {
      state: "member",
      id: "member",
      profile: testProfile("member", true),
      providers: ["google"],
    },
  });
  await expect.element(screen.getByRole("heading", { name: "プレイヤーmber" })).toBeVisible();
  await expect.element(screen.getByText("Google でログイン中")).toBeVisible();
  await expect.element(screen.getByRole("link", { name: /ログイン/ })).not.toBeInTheDocument();
});

test("最初に戦績のあるゲームを選び、ゲームとモードを切り替える", async () => {
  const screen = await render(Mypage, {
    account: { state: "guest", id: "guest", profile: testProfile("guest") },
    mypage: {
      ...empty,
      total: 5,
      standings: [
        { gameId: "four-gomoku", mode: "singles", result: 1, count: 1 },
        { gameId: "four-gomoku", mode: "singles", result: 3, count: 1 },
        { gameId: "four-reversi", mode: "doubles", result: "win", count: 2 },
        { gameId: "reversi", mode: "singles", result: "draw", count: 1 },
      ],
    },
    now,
  });
  const stats = screen.getByRole("region", { name: "戦績" });
  await expect
    .element(stats.getByRole("button", { name: "四人リバーシ", exact: true }))
    .toHaveAttribute("aria-pressed", "true");
  await expect
    .element(stats.getByRole("button", { name: "シングルス" }))
    .toHaveAttribute("aria-pressed", "true");
  await expect.element(stats.getByText("まだ対局がありません。")).toBeVisible();
  await stats.getByRole("button", { name: "ダブルス" }).click();
  await expect.element(stats.getByText("2局")).toBeVisible();
  await expect.element(stats.getByText("勝率 1.000")).toBeVisible();
  await stats.getByRole("button", { name: "リバーシ", exact: true }).click();
  await expect.element(stats.getByRole("heading", { name: "リバーシ" })).toBeVisible();
  await expect.element(stats.getByText("引き分け")).toBeVisible();
  await expect.element(stats.getByText("勝率 .000")).toBeVisible();
  expect(stats.getByRole("list").element().textContent).not.toMatch(/\.\d{3}/);
  await stats.getByRole("button", { name: "四人五目並べ", exact: true }).click();
  await expect.element(stats.getByText("1位率 .500")).toBeVisible();
  expect(stats.getByRole("list").element().textContent).not.toMatch(/\.\d{3}/);
});
