import { testProfile } from "../../../test/profile.ts";
import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 画面と同じトークンで確認する。
import "@tetraboard/ui/tokens.css";
import Mypage from "./Mypage.svelte";

test.each([375, 390])("%ipx で長い名前や日時がカードからはみ出さない", async (width) => {
  await page.viewport(width, 548);
  const longName = "長い名前でも省略せずにすべて表示されることを確かめる相手";
  const now = Date.UTC(2026, 11, 21);
  const screen = await render(Mypage, {
    now,
    account: {
      state: "member",
      id: "member",
      profile: testProfile("member", true),
      providers: ["google"],
    },
    mypage: {
      createdAt: now,
      total: 1,
      standings: [],
      ratings: [],
      trends: [],
      tournamentWins: [],
      knockouts: [],
      tournaments: [],
      recent: {
        before: null,
        matches: [
          {
            publicId: "0123456789",
            rated: true,
            gameId: "four-shogi",
            mode: "doubles",
            result: "draw",
            rating: { placement: 5 },
            endedAt: Date.UTC(2025, 11, 21),
            opponents: [
              { seat: 1, kind: "human", name: "ゲスト1234" },
              {
                seat: 2,
                kind: "human",
                name: longName,
                accountId: "friend",
                mate: true,
                premium: true,
              },
              { seat: 3, kind: "cpu", name: "CPU（つよい）" },
            ],
          },
        ],
      },
    },
  });
  const card = screen.getByRole("link", { name: /四人将棋/ });
  await expect.element(card).toHaveAttribute("href", "/matches/0123456789");
  const container = screen.getByRole("article");
  const bounds = container.element().getBoundingClientRect();
  const opponents = container.getByRole("list", { name: "相手" }).element();
  const first = container.getByText("ゲスト1234", { exact: true }).element();
  const long = container.getByText(longName, { exact: true }).element();
  const cpu = container.getByText("CPU（つよい）", { exact: true }).element();
  const ring = opponents.querySelector(".ring")!.getBoundingClientRect();
  expect(ring.left).toBeGreaterThanOrEqual(opponents.getBoundingClientRect().left);
  expect(ring.right).toBeLessThan(long.getBoundingClientRect().left);
  await expect
    .element(container.getByRole("link", { name: /（Premium）/ }))
    .toHaveAttribute("href", "/users/friend");
  const time = container.getByText("2025年12月21日 09:00", { exact: true }).element();
  expect(getComputedStyle(time).whiteSpace).toBe("nowrap");
  expect(time.getBoundingClientRect().right).toBeLessThanOrEqual(bounds.right);
  await expect
    .poll(() => Number.parseFloat(getComputedStyle(long).fontSize))
    .toBeLessThan(Number.parseFloat(getComputedStyle(first).fontSize));
  expect(long.getBoundingClientRect().top).toBeGreaterThan(first.getBoundingClientRect().top);
  for (const name of [first, long, cpu]) {
    const range = document.createRange();
    range.selectNodeContents(name);
    const text = range.getBoundingClientRect();
    expect(text.left).toBeGreaterThanOrEqual(bounds.left);
    expect(text.right).toBeLessThanOrEqual(opponents.getBoundingClientRect().right + 0.5);
    expect(text.bottom).toBeLessThanOrEqual(bounds.bottom);
    expect(getComputedStyle(name).textOverflow).toBe("clip");
  }
  expect(document.documentElement.scrollWidth).toBe(width);
});
