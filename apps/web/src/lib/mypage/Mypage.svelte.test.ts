import { testProfile } from "../../../test/profile.ts";
import { expect, test, vi } from "vitest";
import { invalidateAll, replaceState } from "$app/navigation";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 画面と同じトークンで確認する。
import "@tetraboard/ui/tokens.css";
import type { Account } from "#lib/auth.ts";
import Mypage from "./Mypage.svelte";

vi.mock("$app/navigation", () => ({
  replaceState: vi.fn<typeof replaceState>(),
  invalidateAll: vi.fn<typeof invalidateAll>(),
}));

const now = Date.UTC(2026, 11, 1);
const empty = {
  createdAt: null,
  total: 0,
  standings: [],
  ratings: [],
  trends: [],
  tournamentWins: [],
  knockouts: [],
  tournaments: [],
  recent: { matches: [], before: null },
};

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
  await expect.element(screen.getByText(/でログイン中/)).not.toBeInTheDocument();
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

test("375px でレートとゲーム名を表示し、ダブルスでは大会優勝だけが残る", async () => {
  await page.viewport(375, 664);
  const gameId = "four-reversi";
  const screen = await render(Mypage, {
    account: {
      state: "member",
      id: "member",
      profile: testProfile("member", true),
      providers: ["google"],
    },
    mypage: {
      ...empty,
      ratings: [{ gameId, games: 5, rating: 1523 }],
      trends: [
        { gameId, games: 4, rating: 1500 },
        { gameId, games: 5, rating: 1523 },
      ],
      tournamentWins: [{ gameId, wins: 2 }],
    },
    now,
  });
  const stats = screen.getByRole("region", { name: "戦績" });
  const game = stats.getByRole("heading", { name: "四人リバーシ" });
  const number = stats.getByText("レート 1523", { exact: true });
  const modes = stats.getByRole("group", { name: "モード" });
  const chart = stats.getByRole("img", { name: "最近2局のレート。1500から1523" });
  await expect.element(game).toBeVisible();
  await expect.element(number).toBeVisible();
  await expect.element(chart).toBeVisible();
  await expect.element(stats.getByText("最近2局のレート", { exact: true })).toBeVisible();
  const wins = stats.getByText("大会優勝 2回");
  await expect.element(wins).toBeVisible();
  for (const element of [game, number, modes]) {
    expect(element.element().getBoundingClientRect().right).toBeLessThanOrEqual(
      stats.element().getBoundingClientRect().right,
    );
  }
  expect(document.documentElement.scrollWidth).toBe(375);
  await modes.getByRole("button", { name: "ダブルス" }).click();
  await expect.element(number).not.toBeInTheDocument();
  await expect.element(chart).not.toBeInTheDocument();
  await expect.element(wins).toBeVisible();
});

test("認定中は局数を出し、履歴が 1 局以下のときは折れ線を出さない", async () => {
  const gameId = "shogi";
  const screen = await render(Mypage, {
    account: { state: "guest", id: "guest", profile: testProfile("guest") },
    mypage: {
      ...empty,
      ratings: [{ gameId, games: 2, rating: 1480 }],
      trends: [{ gameId, games: 2, rating: 1480 }],
      tournamentWins: [{ gameId: "four-gomoku", wins: 1 }],
    },
    now,
  });
  const stats = screen.getByRole("region", { name: "戦績" });
  await stats.getByRole("button", { name: "将棋", exact: true }).click();
  const placement = stats.getByText("認定中 2/5局", { exact: true });
  await expect.element(placement).toBeVisible();
  await expect.element(stats.getByText("1480", { exact: true })).not.toBeInTheDocument();
  await expect.element(stats.getByRole("group", { name: "モード" })).not.toBeInTheDocument();
  await expect.element(stats.getByRole("img", { name: /^最近/ })).not.toBeInTheDocument();
  await stats.getByRole("button", { name: "四人五目並べ", exact: true }).click();
  await expect.element(placement).not.toBeInTheDocument();
  await expect.element(stats.getByRole("img", { name: /^最近/ })).not.toBeInTheDocument();
  await expect.element(stats.getByText("大会優勝 1回")).toBeVisible();
});

test("詳しい戦績へのリンクに選んだゲームとモードを引き継ぐ", async () => {
  const account = { state: "guest", id: "guest", profile: testProfile("guest") } as const;
  const screen = await render(Mypage, { account, mypage: empty, now });
  const entry = screen.getByRole("link", { name: "詳しい戦績 Premium", exact: true });
  await expect.element(entry).not.toBeInTheDocument();
  await screen.rerender({ statsEntry: true });
  await expect.element(entry).toHaveAttribute("href", "/account/stats?game=four-shogi");
  await screen.getByRole("button", { name: "ダブルス" }).click();
  await expect
    .element(entry)
    .toHaveAttribute("href", "/account/stats?game=four-shogi&mode=doubles");
  await screen.getByRole("button", { name: "リバーシ", exact: true }).click();
  await expect.element(entry).toHaveAttribute("href", "/account/stats?game=reversi");
});

test("撃破と完全優勝は四人将棋のシングルスだけで 0 件も表示する", async () => {
  const gameId = "four-shogi";
  const account = { state: "guest", id: "guest", profile: testProfile("guest") } as const;
  const mypage = {
    ...empty,
    total: 17,
    standings: [
      { gameId, mode: "singles", result: 1, count: 14 },
      { gameId, mode: "doubles", result: "win", count: 2 },
      { gameId: "shogi", mode: "singles", result: "win", count: 1 },
    ],
    knockouts: [{ gameId, games: 14, knockouts: 12, perfect: 2 }],
  } satisfies import("./records.ts").MypageData;
  const screen = await render(Mypage, { account, mypage, now });
  const stats = screen.getByRole("region", { name: "戦績" });
  await expect.element(stats.getByText("撃破 12・撃破率 .857・完全優勝 2回")).toBeVisible();
  await stats.getByRole("button", { name: "ダブルス" }).click();
  await expect.element(stats.getByText(/撃破率/)).not.toBeInTheDocument();
  await stats.getByRole("button", { name: "将棋", exact: true }).click();
  await expect.element(stats.getByText(/撃破率/)).not.toBeInTheDocument();
  await screen.rerender({
    mypage: { ...mypage, knockouts: [{ gameId, games: 14, knockouts: 0, perfect: 0 }] },
  });
  await stats.getByRole("button", { name: "四人将棋", exact: true }).click();
  await expect.element(stats.getByText("撃破 0・撃破率 .000・完全優勝 0回")).toBeVisible();
});

test("プロフィール保存で読み直し、帯と戦績の上に新しい値を出す", async () => {
  await page.viewport(390, 664);
  const screen = await render(Mypage, {
    account: {
      state: "member",
      id: "member",
      providers: ["google"],
      profile: { ...testProfile("member", true), name: "四つ葉", nameSet: true },
    },
    mypage: empty,
    now,
  });
  const details = { message: "対局募集中", favoriteGames: ["reversi"] };
  const send = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ profile: details }));
  try {
    await screen.getByRole("button", { name: "ひとことと好きなゲームを書く" }).click();
    const dialog = screen.getByRole("dialog", { name: "プロフィールの編集" });
    await dialog.getByRole("textbox", { name: "ひとこと" }).fill(details.message);
    await dialog.getByRole("button", { name: "リバーシ", exact: true }).click();
    await dialog.getByRole("button", { name: "保存", exact: true }).click();
    await expect.poll(() => vi.mocked(invalidateAll).mock.calls.length).toBe(1);
    await expect.element(dialog).not.toBeInTheDocument();
    await screen.rerender({ details });
    await expect.element(screen.getByText(details.message, { exact: true })).toBeVisible();
    await expect
      .element(
        screen.getByRole("list", { name: "好きなゲーム" }).getByRole("link", { name: "リバーシ" }),
      )
      .toHaveAttribute("href", "/games/reversi");
  } finally {
    send.mockRestore();
  }
});
