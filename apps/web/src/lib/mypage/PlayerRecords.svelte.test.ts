import { expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 画面の寸法をトークン付きで確かめる。
import "@tetraboard/ui/tokens.css";
import { replaceState } from "$app/navigation";
import PlayerRecords from "./PlayerRecords.svelte";
import type { MatchPage, MypageData } from "./records.ts";

vi.mock("$app/state", () => ({ page: { url: new URL("/account", location.origin), state: {} } }));
vi.mock("$app/navigation", () => ({
  replaceState: vi.fn<typeof replaceState>().mockResolvedValue(undefined),
}));

const initial: MatchPage = {
  matches: [
    {
      publicId: "public-history",
      gameId: "shogi",
      rated: false,
      mode: "singles",
      result: "win",
      endedAt: 0,
      opponents: [],
    },
  ],
  before: null,
};
const mypage: MypageData = {
  createdAt: 0,
  total: 1,
  standings: [],
  ratings: [],
  trends: [],
  tournamentWins: [],
  tournaments: [],
  knockouts: [],
  recent: initial,
};

test("375px で種類を選べる。ゲームを加え、古い応答を捨てて絞り込みを外す", async () => {
  await page.viewport(375, 650);
  const old = Promise.withResolvers<Response>();
  const empty = { matches: [], before: null };
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockReturnValueOnce(old.promise)
    .mockResolvedValueOnce(Response.json(empty))
    .mockResolvedValueOnce(Response.json(initial))
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(Response.json(empty));
  vi.stubGlobal("fetch", fetch);
  try {
    const screen = await render(PlayerRecords, {
      mypage,
      matchesUrl: "/api/account/matches",
      now: 0,
    });
    const region = screen.getByRole("region", { name: "最近の対局" });
    const radios = region.getByRole("radio").elements();
    expect(radios).toHaveLength(5);
    expect(new Set(radios.map((radio) => radio.getBoundingClientRect().top)).size).toBe(1);
    await region.getByRole("radio", { name: "レート戦", exact: true }).click();
    expect(fetch).toHaveBeenNthCalledWith(1, "/api/account/matches?kind=rated");
    await region.getByRole("button", { name: /ゲーム: すべて/ }).click();
    const sheet = screen.getByRole("dialog", { name: "ゲームで絞り込む" });
    await sheet.getByRole("button", { name: "将棋", exact: true }).click();
    expect(fetch).toHaveBeenNthCalledWith(2, "/api/account/matches?kind=rated&game=shogi");
    await expect.element(region.getByText("将棋のレート戦の対局はまだありません。")).toBeVisible();
    old.resolve(Response.json(initial));
    await region.getByRole("button", { name: "絞り込みを外す" }).click();
    expect(fetch).toHaveBeenNthCalledWith(3, "/api/account/matches");
    await expect.element(region.getByRole("link", { name: "将棋" })).toBeVisible();
    await region.getByRole("radio", { name: "CPU 戦" }).click();
    await expect
      .element(region.getByRole("alert"))
      .toHaveTextContent("対局を読み込めませんでした。");
    await expect.element(region.getByRole("radio", { name: "CPU 戦" })).toBeChecked();
    await region.getByRole("button", { name: "もう一度読む" }).click();
    expect(fetch).toHaveBeenNthCalledWith(5, "/api/account/matches?kind=cpu");
    await expect.element(region.getByText("CPU 戦の対局はまだありません。")).toBeVisible();
    expect(vi.mocked(replaceState).mock.calls.map(([url]) => (url as URL).search)).toEqual([
      "?kind=rated",
      "?kind=rated&game=shogi",
      "",
      "?kind=cpu",
    ]);
  } finally {
    vi.unstubAllGlobals();
  }
});

test("好きなゲームを戦績の見出しより上に一覧の順で出し、空なら省く", async () => {
  const screen = await render(PlayerRecords, {
    mypage,
    matchesUrl: "/api/account/matches",
    now: 0,
    favoriteGames: ["reversi", "four-shogi"],
  });
  const list = screen.getByRole("list", { name: "好きなゲーム" });
  await expect.element(list).toBeVisible();
  expect(
    list
      .getByRole("link")
      .elements()
      .map((link) => link.getAttribute("href")),
  ).toEqual(["/games/four-shogi", "/games/reversi"]);
  const standings = screen.getByRole("heading", { name: "戦績" }).element();
  expect(
    list.element().compareDocumentPosition(standings) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  await screen.rerender({ favoriteGames: [] });
  await expect.element(list).not.toBeInTheDocument();
});
