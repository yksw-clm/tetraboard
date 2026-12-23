import { expect, test, vi } from "vitest";
import { commands, page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 画面と同じトークンで確認する。
import "@tetraboard/ui/tokens.css";
import { testProfile } from "../../../test/profile.ts";
import Page from "./+page.svelte";

declare module "vitest/browser" {
  interface BrowserCommands {
    tapButton: (name: string) => Promise<void>;
  }
}

vi.mock("$app/state", () => ({ page: { url: new URL("/", location.origin) } }));
vi.mock("$app/navigation", () => ({
  invalidate: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
}));

test("★をタップして並びが変わっても焦点の枠が出ず、カードの左右の高さがそろう", async () => {
  await page.viewport(390, 664);
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 204 })),
  );
  try {
    const screen = await render(Page, {
      data: {
        account: { state: "guest", id: "guest", profile: testProfile("guest") },
        suspension: null,
        bell: { unread: false },
        availableProviders: [],
        announcement: null,
        now: 0,
        boardTopics: null,
        previous: null,
        rooms: [],
        favorites: [],
        ratings: [],
      },
    });
    // レートのあるカードがなければ、狭い画面でも名前の左は今のとおり。
    const title = screen.getByText("四人五目並べ", { exact: true }).element().closest(".name")!;
    expect(getComputedStyle(title).paddingLeft).toBe("12px");
    const name = "四人五目並べをお気に入りにする";
    const button = screen.getByRole("button", { name, exact: true });
    const before = button.element().getBoundingClientRect();
    await commands.tapButton(name);
    const cards = screen.getByRole("list").getByRole("link").all();
    const after = button.element().getBoundingClientRect();
    expect(after.top).toBeLessThan(before.top);
    expect(after.right).toBeLessThan(before.right);
    const disc = button.element().firstElementChild!;
    expect(getComputedStyle(disc).outlineStyle).toBe("none");
    for (let i = 0; i < cards.length; i += 2) {
      const left = cards[i]!.element().getBoundingClientRect();
      const right = cards[i + 1]!.element().getBoundingClientRect();
      expect(left.left).toBeLessThan(right.left);
      expect(left.top).toBeCloseTo(right.top);
      expect(left.bottom).toBeCloseTo(right.bottom);
    }
  } finally {
    vi.unstubAllGlobals();
  }
});

test("390px で四人五目並べの名前を 4 桁では縮めず、375px の 5 桁でも重ならない", async () => {
  await page.viewport(390, 664);
  const data = {
    account: {
      state: "member" as const,
      id: "member",
      profile: testProfile("member", true),
      providers: ["google" as const],
    },
    suspension: null,
    bell: { unread: false },
    availableProviders: [],
    announcement: null,
    now: 0,
    boardTopics: null,
    previous: null,
    rooms: [],
    favorites: [],
    ratings: [{ gameId: "four-gomoku", rating: 2987, games: 5 }],
  };
  const screen = await render(Page, { data });
  const card = screen.getByRole("link", { name: /四人五目並べ/ });
  const label = card.getByText("四人五目並べ", { exact: true });
  await expect.element(label).toBeVisible();
  const name = label.element();
  expect(getComputedStyle(name).fontSize).toBe(
    getComputedStyle(name).getPropertyValue("--fs-lobby-game").trim(),
  );
  await page.viewport(375, 548);
  const initialHeight = card.element().getBoundingClientRect().height;
  await screen.rerender({
    data: { ...data, ratings: [{ gameId: "four-gomoku", rating: 12345, games: 5 }] },
  });
  const number = card.getByText("12345", { exact: true });
  await expect.element(number).toBeVisible();
  const range = document.createRange();
  range.selectNodeContents(name);
  await expect
    .poll(() => range.getBoundingClientRect().right)
    .toBeLessThanOrEqual(number.element().getBoundingClientRect().left);
  expect(card.element().getBoundingClientRect().height).toBeCloseTo(initialHeight);
});
