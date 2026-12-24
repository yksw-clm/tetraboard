import { invalidate } from "$app/navigation";
import { afterEach, expect, test, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import { playerProfile } from "#lib/profile/players.ts";
import TournamentPlay from "#lib/tournaments/TournamentPlay.svelte";
import { connectTournamentQueue } from "#lib/tournaments/queue-connection.ts";
import type { TournamentStatus } from "@tetraboard/tournament";
import type { PageData } from "./$types";
import Page from "./+page.svelte";

vi.mock("$app/navigation", () => ({
  invalidate: vi.fn<typeof invalidate>(async () => {}),
  goto: vi.fn<() => Promise<void>>(async () => {}),
  replaceState: vi.fn<() => void>(),
}));
vi.mock("#lib/tournaments/queue-connection.ts", () => ({
  connectTournamentQueue: vi.fn<typeof connectTournamentQueue>(),
}));
vi.mock("$app/state", () => ({ page: { url: new URL("https://tetraboard.net/tournaments/49") } }));

const upcoming = {
  account: { state: "none" },
  suspension: null,
  bell: { unread: false },
  availableProviders: [],
  version: "current",
  standings: [],
  people: 0,
  champions: [],
  guest: false,
  TournamentPlay: null,
  entryClosesAt: null,
  suspended: false,
  next: null,
  push: false,
  vapidPublicKey: null,
  boardTopic: 12,
  now: Date.now(),
  refreshAt: [],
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
} satisfies Extract<PageData, { version: "current" }>;

test("開催前は時計、開始までの時間、点の決まりを出す", async () => {
  const screen = await render(Page, { data: upcoming });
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

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.mocked(invalidate).mockClear();
});

function detail(status: TournamentStatus, count = 0, ownRank?: number) {
  const standings = Array.from({ length: count }, (_, i) => ({
    key: `player-${i + 1}`,
    rank: i + 1,
    player: playerProfile(`player-${i + 1}`),
    units: 48,
    games: 3,
    firsts: 1,
    knockouts: 2,
    rankSum: 6,
    own: ownRank === i + 1,
  }));
  return {
    ...upcoming,
    event: { ...upcoming.event, status, countdown: null },
    standings,
    people: count,
    champions: standings.filter(({ rank }) => rank === 1),
    guest: ownRank !== undefined,
  };
}

test("開催中は帯に自分の成績を出し、順位表には上位 10 人と本人を出す", async () => {
  const data = detail("running", 23, 13);
  const screen = await render(Page, { data });
  await expect.element(screen.getByText("開催中 · 22:00まで · 23人が参加")).toBeVisible();
  const own = screen.getByRole("group", { name: "自分の成績" });
  await expect.element(own.getByText("13位")).toBeVisible();
  await expect.element(own.getByText("23人中")).toBeVisible();
  await expect.element(own.getByText("4点")).toBeVisible();
  await expect.element(own.getByText("3局")).toBeVisible();
  const table = screen.getByRole("table");
  await expect.element(table.getByText(data.standings[12]!.player.name)).toBeVisible();
  await expect.element(table.getByText(data.standings[11]!.player.name)).not.toBeInTheDocument();
  await expect.element(screen.getByRole("heading", { name: "順位表" })).toBeVisible();
});

test("結果待ちも参加人数と暫定順位を出す", async () => {
  const screen = await render(Page, { data: detail("closing", 2, 1) });
  await expect.element(screen.getByText("結果待ち · 2人が参加")).toBeVisible();
  await expect
    .element(screen.getByRole("group", { name: "自分の成績" }).getByText("1位", { exact: true }))
    .toBeVisible();
  await expect.element(screen.getByRole("heading", { name: "順位表" })).toBeVisible();
});

test("開催中に参加者がいなければ空の順位表を案内する", async () => {
  const screen = await render(Page, { data: detail("running") });
  await expect.element(screen.getByText("開催中 · 22:00まで")).toBeVisible();
  await expect.element(screen.getByText("まだ対局した人はいません。")).toBeVisible();
});

test("終了後は同率優勝者、自分の成績、全員の最終順位を出す", async () => {
  const data = detail("finished", 13, 13);
  data.standings[1]!.rank = 1;
  data.champions = data.standings.slice(0, 2);
  const screen = await render(Page, { data });
  await expect
    .element(screen.getByText("12月26日(土) 20:00〜22:00 · 終了 · 13人が参加"))
    .toBeVisible();
  expect(screen.getByText("優勝", { exact: true }).all()).toHaveLength(2);
  const own = screen.getByRole("region", { name: "自分の成績" });
  await expect.element(own.getByText("13位")).toBeVisible();
  await expect.element(screen.getByRole("heading", { name: "最終順位" })).toBeVisible();
  await expect
    .element(screen.getByRole("table").getByText(data.standings[11]!.player.name))
    .toBeVisible();
  await screen.getByRole("button", { name: "共有" }).click();
  const sheet = screen.getByRole("dialog", { name: "結果を共有" });
  await expect.element(sheet.getByText("第49回 四人将棋大会で13位でした。")).toBeVisible();
  await expect.element(sheet.getByText(data.standings[0]!.player.name)).not.toBeInTheDocument();
});

test("確定した参加者なしの回は不成立と表示する", async () => {
  const screen = await render(Page, { data: detail("finished") });
  await expect.element(screen.getByText("12月26日(土) 20:00〜22:00 · 不成立")).toBeVisible();
  await expect
    .element(screen.getByText("参加した人はいなかったので、この回は不成立になりました。"))
    .toBeVisible();
  await expect.element(screen.getByRole("button", { name: "共有" })).not.toBeInTheDocument();
});

test("ゲストが優勝した最終結果にはログインへの案内を出す", async () => {
  const screen = await render(Page, { data: detail("finished", 3, 1) });
  const own = screen.getByRole("region", { name: "自分の成績" });
  await expect.element(own.getByText("優勝", { exact: true })).toBeVisible();
  await expect
    .element(own.getByRole("link", { name: "ログインする" }))
    .toHaveAttribute("href", "/login");
});

test.each(["running", "closing"] as const)(
  "%s の間は見えているページを 60 秒ごとに読み直す",
  async (status) => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    const screen = await render(Page, { data: detail(status) });
    vi.advanceTimersByTime(59_999);
    expect(invalidate).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(invalidate).toHaveBeenCalledExactlyOnceWith("tournament:detail");

    visibility.mockReturnValue("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    vi.advanceTimersByTime(120_000);
    expect(invalidate).toHaveBeenCalledTimes(1);

    visibility.mockReturnValue("visible");
    document.dispatchEvent(new Event("visibilitychange"));
    expect(invalidate).toHaveBeenCalledTimes(2);

    await screen.rerender({ data: detail("finished") });
    vi.advanceTimersByTime(120_000);
    document.dispatchEvent(new Event("visibilitychange"));
    expect(invalidate).toHaveBeenCalledTimes(2);
  },
);

test("同じ大会の順位を読み直しても待ち合わせのカードを作り直さない", async () => {
  const data = {
    ...detail("running", 2, 2),
    TournamentPlay,
    entryClosesAt: Date.now() + 300_000,
  };
  const cancel = vi.fn<() => void>();
  vi.mocked(connectTournamentQueue).mockReturnValueOnce({ cancel });
  const screen = await render(Page, { data });
  await screen.getByRole("button", { name: "対局する" }).click();
  const [, events] = vi.mocked(connectTournamentQueue).mock.lastCall!;
  events.state({
    type: "waiting",
    people: 2,
    clockOffset: 0,
    nextDepartureAt: Date.now() + 120_000,
    lastDepartureAt: data.entryClosesAt,
    paused: false,
    waitingRoom: false,
  });
  await expect.element(screen.getByRole("timer")).toBeVisible();
  await screen.rerender({
    data: { ...detail("running", 3, 2), TournamentPlay, entryClosesAt: data.entryClosesAt },
  });
  await expect.element(screen.getByText("開催中 · 22:00まで · 3人が参加")).toBeVisible();
  await expect.element(screen.getByRole("timer")).toBeVisible();
  expect(connectTournamentQueue).toHaveBeenCalledTimes(1);
  expect(cancel).not.toHaveBeenCalled();
});

test.each(["upcoming", "finished", "cancelled"] as const)(
  "%s では 60 秒ごとにページを読み直さない",
  async (status) => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    await render(Page, { data: detail(status) });
    vi.advanceTimersByTime(120_000);
    document.dispatchEvent(new Event("visibilitychange"));
    expect(invalidate).not.toHaveBeenCalled();
  },
);
