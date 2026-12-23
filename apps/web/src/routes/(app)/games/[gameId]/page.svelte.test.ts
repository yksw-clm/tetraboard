import { testProfile } from "../../../../../test/profile.ts";
import { page, userEvent } from "vitest/browser";
import { afterEach, expect, test, vi } from "vitest";
import { render } from "vitest-browser-svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 画面と同じトークンで確認する。
import "@tetraboard/ui/tokens.css";
import { connectRatedQueue } from "#lib/rated/connection.ts";
import { goto } from "$app/navigation";
import type { Account } from "#lib/auth.ts";
import { lobbyGames } from "#lib/lobby/catalog.ts";
import type { OpenRoom } from "#lib/lobby/open-rooms.ts";
import Page from "./+page.svelte";

const appPage = vi.hoisted(() => ({ url: new URL("/", location.origin), state: {} }));
vi.mock("$app/state", () => ({ page: appPage }));

vi.mock("$app/navigation", () => ({
  goto: vi.fn<typeof goto>().mockResolvedValue(undefined),
  invalidate: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
}));

vi.mock("#lib/rated/connection.ts", () => ({
  connectRatedQueue: vi.fn<typeof connectRatedQueue>(),
}));

const guest = { state: "guest", id: "guest", profile: testProfile("guest") } satisfies Account;
const intro = {
  name: "四人将棋",
  lead: "四人将棋は、9×9 の盤を 4 人で囲んで指す将棋です。",
  questions: [
    {
      question: "登録しなくても遊べますか？",
      answer: ["はい。登録もログインも要りません。"],
    },
  ],
};

function gamePage(
  account: Account,
  rooms: OpenRoom[] = [],
  ranking: { ratedOpen: boolean; leader: { name: string; wins: number } | null } = {
    ratedOpen: false,
    leader: null,
  },
) {
  return render(Page, {
    data: {
      account,
      game: lobbyGames[0],
      intro,
      rooms,
      suspension: null,
      bell: { unread: false },
      availableProviders: [],
      ownRating: null,
      recent: { matches: [], before: null },
      now: 0,
      ...ranking,
    },
  });
}

afterEach(() => {
  appPage.url = new URL("/", location.origin);
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

test("紹介と閉じた FAQ を表示し、質問を押すと答えが見える", async () => {
  const screen = await gamePage(guest);
  const section = screen.getByRole("region", { name: "四人将棋について" });
  await expect.element(section.getByRole("heading", { level: 2 })).toBeVisible();
  await expect.element(section.getByRole("heading", { name: "よくある質問" })).toBeVisible();
  await expect.element(section.getByText(intro.lead)).toBeVisible();
  const summary = section.getByText("登録しなくても遊べますか？", { exact: true });
  const details = summary.element().closest("details");
  expect(details?.open).toBe(false);
  const answer = section.getByText("はい。登録もログインも要りません。");
  await expect.element(answer).toBeInTheDocument();
  await expect.element(answer).not.toBeVisible();
  await summary.click();
  expect(details?.open).toBe(true);
  await expect.element(answer).toBeVisible();
});

test("公式 X は新しいタブで開く", async () => {
  const screen = await gamePage(guest);
  const link = screen.getByRole("link", {
    name: "TetraBoard の公式 X（@tetraboard、新しいタブで開く）",
  });
  await expect.element(link).toHaveTextContent("公式 X @tetraboard");
  await expect.element(link).toHaveAttribute("href", "https://x.com/tetraboard");
  await expect.element(link).toHaveAttribute("target", "_blank");
  await expect.element(link).toHaveAttribute("rel", "noopener noreferrer");
});

test("公開ルームがないときは件数と案内を出す", async () => {
  const screen = await gamePage(guest);
  await expect.element(screen.getByText("0件")).toBeVisible();
  await expect.element(screen.getByRole("region", { name: "最近の対局" })).not.toBeInTheDocument();
  await expect
    .element(screen.getByRole("link", { name: "ルールと遊び方" }))
    .toHaveAttribute("href", "/games/four-shogi/rules");
  await expect.element(screen.getByText("いま公開されているルームはありません。")).toBeVisible();
  await expect.element(screen.getByText("ルームを作ると、ここに出ます。")).toBeVisible();
  await expect.element(screen.getByRole("link", { name: "ランキング", exact: true })).toBeVisible();
});

test("ランキングへの入口に首位の名前と今月の優勝数を出す", async () => {
  const leader = { name: "ながい名前のプレイヤー", wins: 1234 };
  const screen = await gamePage(guest, [], { ratedOpen: true, leader });
  const card = screen.getByRole("link", { name: /ランキング/ });
  await expect.element(card).toHaveAttribute("href", "/games/four-shogi/ranking");
  await expect.element(card.getByText(leader.name, { exact: true })).toBeVisible();
  await expect.element(card.getByText("今月の優勝", { exact: true })).toBeVisible();
  await expect.element(card.getByText("1234回", { exact: true })).toBeVisible();
});

const jst = (text: string) => Date.parse(`${text}+09:00`);

test("大会の札は、ふだんはランキングの下、開催中と結果待ちはランキングの上に出す", async () => {
  const event = {
    number: 87,
    gameId: "four-shogi",
    title: "第87回 四人将棋大会",
    startsAt: jst("2026-12-26T20:00"),
    endsAt: jst("2026-12-26T22:00"),
    lastStartAt: jst("2026-12-26T21:55"),
    clock: "秒読み30秒",
  };
  const order = () =>
    screen
      .getByRole("link", { name: /^(ランキング|大会)/ })
      .elements()
      .map((link) => (link.getAttribute("href")!.includes("ranking") ? "ranking" : "tournament"));
  const now = jst("2026-12-24T12:00");
  vi.useFakeTimers({ now, toFake: ["Date", "setTimeout", "clearTimeout"] });
  const screen = await render(Page, {
    data: {
      account: guest,
      game: lobbyGames[0],
      intro,
      rooms: [],
      suspension: null,
      bell: { unread: false },
      availableProviders: [],
      ownRating: null,
      recent: { matches: [], before: null },
      now,
      ratedOpen: false,
      leader: null,
      tournament: { weekly: "毎週土曜 20:00〜22:00", events: [event] },
    },
  });
  try {
    const card = screen.getByRole("link", { name: /^大会/ });
    // 時計を止めている間は expect.element の待ちが進まないので、DOM を直に読む。
    expect(card.element().getAttribute("href")).toBe("/tournaments/87");
    expect(card.element().textContent).toMatch(/毎週土曜 20:00〜22:00\s*・\s*次は 12月26日\(土\)/);
    expect(order()).toEqual(["ranking", "tournament"]);

    vi.setSystemTime(jst("2026-12-26T20:40"));
    await vi.advanceTimersByTimeAsync(61_000);
    expect(card.element().textContent).toMatch("開催中");
    expect(card.element().textContent).toMatch(/22:00 まで\s*・\s*秒読み30秒/);
    expect(order()).toEqual(["tournament", "ranking"]);

    vi.setSystemTime(jst("2026-12-26T21:58"));
    await vi.advanceTimersByTimeAsync(61_000);
    expect(card.element().textContent).toMatch("結果待ち");
    expect(card.element().textContent).toMatch("受付は 21:55 まで");
    expect(order()).toEqual(["tournament", "ranking"]);
  } finally {
    vi.useRealTimers();
  }
});

test("首位がいないときもランキングへの入口を出す", async () => {
  const screen = await gamePage(guest, [], { ratedOpen: true, leader: null });
  const card = screen.getByRole("link", { name: "ランキング", exact: true });
  await expect.element(card).toHaveAttribute("href", "/games/four-shogi/ranking");
  await expect.element(card.getByText("1位", { exact: true })).not.toBeInTheDocument();
});

test("状態で絞り込むと対象のルームだけを出す", async () => {
  const room: OpenRoom = {
    roomId: "waiting",
    name: "待機のルーム",
    gameId: "four-shogi",
    status: "waiting",
    openSeats: 1,
    seats: [{ kind: "empty", host: false }],
    mine: false,
  };
  const screen = await gamePage(guest, [
    room,
    { ...room, roomId: "full", name: "満席のルーム", openSeats: 0 },
    { ...room, roomId: "playing", name: "対局のルーム", status: "playing", openSeats: 0 },
  ]);
  const filters = screen.getByRole("group", { name: "状態で絞り込む" });
  await filters.getByRole("button", { name: "募集中" }).click();
  await expect
    .element(screen.getByRole("link", { name: "参加する" }))
    .toHaveAttribute("href", "/rooms/waiting");
  await expect
    .element(screen.getByRole("link", { name: "観戦する" }))
    .toHaveAttribute("href", "/rooms/waiting");
  await expect.element(screen.getByRole("listitem")).toHaveLength(1);
  await filters.getByRole("button", { name: "対局中" }).click();
  await expect
    .element(screen.getByRole("link", { name: "観戦する" }))
    .toHaveAttribute("href", "/rooms/playing");
  await filters.getByRole("button", { name: "すべて" }).click();
  await expect.element(screen.getByRole("listitem")).toHaveLength(3);
});

test("キーボードでシートを開き、既定値から両方なしは選べない", async () => {
  await page.viewport(375, 548);
  const screen = await gamePage(guest);
  (screen.getByRole("button", { name: "ルームを作る" }).element() as HTMLElement).focus();
  await userEvent.keyboard("{Enter}");
  const dialog = page.getByRole("dialog", { name: "ルームを作る" });
  await expect.element(dialog).toBeVisible();
  const sheet = dialog.element();
  await expect.poll(() => sheet.getBoundingClientRect().bottom).toBe(548);
  const mode = dialog.getByRole("radio", { name: "シングルス" });
  await expect.element(mode).toHaveFocus();
  await expect.element(mode).toBeChecked();
  await expect.element(dialog.getByRole("radio", { name: "5分" })).toBeChecked();
  await expect.element(dialog.getByRole("radio", { name: "30秒" })).toBeChecked();
  const restriction = dialog.getByRole("group", { name: "三人攻撃禁止" });
  const enabled = restriction.getByRole("radio", { name: "入れる" });
  const disabled = restriction.getByRole("radio", { name: "入れない" });
  await expect.element(enabled).toBeChecked();
  await disabled.click();
  await dialog.getByRole("radio", { name: "ダブルス" }).click();
  await expect.element(enabled).toBeDisabled();
  await expect.element(disabled).toBeDisabled();
  await expect.element(restriction.getByText("ダブルスでは働きません。")).toBeVisible();
  await mode.click();
  await expect.element(disabled).toBeChecked();
  const noMain = dialog
    .getByRole("group", { name: "持ち時間" })
    .getByRole("radio", { name: "なし" });
  const noByoyomi = dialog
    .getByRole("group", { name: "秒読み" })
    .getByRole("radio", { name: "なし" });
  await noMain.click();
  await expect.element(noByoyomi).toBeDisabled();
  await dialog.getByRole("radio", { name: "1分" }).click();
  await noByoyomi.click();
  await expect.element(noMain).toBeDisabled();
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => sheet.isConnected).toBe(false);
});

test("ダブルスでゲストを作成してからルームに入る", async () => {
  await page.viewport(1280, 800);
  const fetchMock = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(new Response(null, { status: 201 }))
    .mockResolvedValueOnce(Response.json({ roomId: "room" }));
  vi.stubGlobal("fetch", fetchMock);
  const screen = await gamePage({ state: "none" });
  await screen.getByRole("button", { name: "ルームを作る" }).click();
  const dialog = page.getByRole("dialog", { name: "ルームを作る" });
  await expect.element(dialog).toBeVisible();
  expect(dialog.element().getBoundingClientRect().bottom).toBeLessThan(800);
  const name = dialog.getByRole("textbox", { name: "ルーム名" });
  await expect.element(name).toHaveValue("ゲストの部屋");
  await name.fill("👩‍👩‍👧‍👦".repeat(21));
  await expect
    .element(dialog.getByRole("alert"))
    .toHaveTextContent("ルーム名は20文字までです。改行、制御文字、URLは使えません。");
  await expect.element(dialog.getByRole("button", { name: "ルームを作る" })).toBeDisabled();
  await name.fill("友達と対局");
  await dialog.getByRole("radio", { name: "入れない" }).click();
  await dialog.getByRole("radio", { name: "ダブルス" }).click();
  await expect.element(dialog.getByText("2 人ずつのチームで戦います。")).toBeVisible();
  await dialog.getByRole("button", { name: "ルームを作る" }).click();
  await vi.waitFor(() => expect(goto).toHaveBeenCalledWith("/rooms/room"));
  expect(fetchMock.mock.calls.map(([path]) => path)).toEqual(["/api/session/guest", "/api/rooms"]);
  expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toEqual({
    gameId: "four-shogi",
    name: "友達と対局",
    settings: {
      mode: "doubles",
      timeControl: { mainMs: 300_000, byoyomiMs: 30_000 },
      threePlayerAttackProhibited: false,
    },
  });
});

test("作成に失敗したときはシートに文を出す", async () => {
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 429 }));
  vi.stubGlobal("fetch", fetchMock);
  const screen = await gamePage(guest);
  await screen.getByRole("button", { name: "ルームを作る" }).click();
  const dialog = page.getByRole("dialog", { name: "ルームを作る" });
  await dialog.getByRole("button", { name: "ルームを作る" }).click();
  await expect.element(dialog.getByRole("alert")).toHaveTextContent("ルームを作れませんでした。");
  await expect.element(dialog.getByRole("button", { name: "ルームを作る" })).toBeEnabled();
});

test.each([
  ["reversi", "リバーシ", {}, true],
  ["gomoku", "五目並べ", { forbiddenRules: true }, true],
  ["shogi", "将棋", {}, true],
])("%s のゲームページから 2 人用のルームを作る", async (gameId, name, fixed, canAddCpu) => {
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ roomId: "room" }));
  vi.stubGlobal("fetch", fetchMock);
  const screen = await render(Page, {
    data: {
      account: guest,
      game: lobbyGames.find(({ id }) => id === gameId)!,
      intro: { name, lead: "", questions: [] },
      rooms: [],
      suspension: null,
      bell: { unread: false },
      availableProviders: [],
      ratedOpen: false,
      leader: null,
      ownRating: null,
      recent: { matches: [], before: null },
      now: 0,
    },
  });
  await expect.element(screen.getByRole("heading", { name, exact: true })).toBeVisible();
  await screen.getByRole("button", { name: "ルームを作る" }).click();
  const dialog = page.getByRole("dialog", { name: "ルームを作る" });
  await expect.element(dialog.getByText(/CPU も入れられます/)).toHaveLength(Number(canAddCpu));
  await expect.element(dialog.getByRole("radio", { name: "シングルス" })).not.toBeInTheDocument();
  await dialog.getByRole("button", { name: "ルームを作る" }).click();
  await vi.waitFor(() => expect(goto).toHaveBeenCalledWith("/rooms/room"));
  expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({
    gameId,
    name: "ゲストuestの部屋",
    settings: { ...fixed, timeControl: { mainMs: 300_000, byoyomiMs: 30_000 } },
  });
});

test("練習のシートの初期値を出し、選択と開始の頼みを保存する", async () => {
  await page.viewport(375, 650);
  const game = lobbyGames[0];
  const optionsKey = `tetraboard:practice-options:${game.id}`;
  const requestKey = `tetraboard:practice:${game.id}:start`;
  localStorage.removeItem(optionsKey);
  sessionStorage.removeItem(requestKey);
  try {
    const screen = await gamePage(guest);
    const practice = screen.getByRole("button", { name: "CPU と練習" });
    await expect.element(screen.getByRole("button", { name: "ルームを作る" })).toBeVisible();
    (practice.element() as HTMLElement).focus();
    await userEvent.keyboard("{Enter}");
    const dialog = screen.getByRole("dialog", { name: "CPU と練習" });
    const easy = dialog.getByRole("radio", { name: "やさしい" });
    await expect.element(easy).toBeChecked();
    await expect.element(easy).toHaveFocus();
    await expect.element(dialog.getByRole("radio", { name: "シングルス" })).toBeChecked();
    await expect.element(dialog.getByText("持ち時間 10分・秒読み 30秒")).toBeVisible();
    await dialog.getByRole("radio", { name: "つよい" }).click();
    await dialog.getByRole("radio", { name: "ダブルス" }).click();
    await dialog.getByRole("button", { name: "対局を始める" }).click();
    const values = { level: 3, side: "random", mode: "doubles" };
    expect(JSON.parse(localStorage.getItem(optionsKey)!)).toEqual(values);
    expect(JSON.parse(sessionStorage.getItem(requestKey)!)).toEqual(values);
    expect(goto).toHaveBeenCalledWith(`/games/${game.id}/practice`);
    await dialog.getByRole("button", { name: "閉じる" }).click();
    await practice.click();
    await expect.element(dialog.getByRole("radio", { name: "つよい" })).toBeChecked();
    await expect.element(dialog.getByRole("radio", { name: "ダブルス" })).toBeChecked();
  } finally {
    localStorage.removeItem(optionsKey);
    sessionStorage.removeItem(requestKey);
  }
});

test("レート戦のシートで人数と停止を知らせ、閉じると探すのをやめる", async () => {
  await page.viewport(375, 548);
  const cancel = vi.fn<() => void>();
  vi.mocked(connectRatedQueue).mockReturnValueOnce({ cancel });
  const member = { ...guest, state: "member", providers: ["google"] } satisfies Account;
  const ranking = { ratedOpen: true, leader: null };
  const path = `/games/${lobbyGames[0].id}`;
  appPage.url = new URL(`${path}?rated=1`, location.origin);
  const screen = await gamePage(member, [], ranking);
  await expect
    .element(screen.getByRole("button", { name: /レート戦.*認定中 0\/5局/, includeHidden: true }))
    .toBeVisible();
  const dialog = screen.getByRole("dialog", { name: "レート戦" });
  await expect.element(dialog.getByText("一手 30秒")).toBeVisible();
  await dialog.getByRole("button", { name: "対戦相手を探す" }).click();
  const [, events] = vi.mocked(connectRatedQueue).mock.calls[0]!;
  await expect.element(dialog.getByText(/ほかに .* 人が待っています/)).not.toBeInTheDocument();
  const fillNotice = dialog.getByText("20秒たつと CPU と対局します");
  await expect.element(fillNotice).not.toBeInTheDocument();
  events.state({ type: "waiting", others: 2, paused: false, cpuFill: true });
  await expect.element(fillNotice).toBeVisible();
  events.state({ type: "waiting", others: 2, paused: true, cpuFill: true });
  await expect.element(fillNotice).not.toBeInTheDocument();
  await expect.element(dialog.getByText("ほかに 2 人が待っています")).toBeVisible();
  await expect
    .element(dialog.getByText("メンテナンスのため、いまは対局を始めていません"))
    .toBeVisible();
  await dialog.getByRole("button", { name: "やめる" }).click();
  await expect.element(dialog).not.toBeInTheDocument();
  expect(cancel).toHaveBeenCalledOnce();
  const clean = new URL(path, location.origin);
  const options = { state: appPage.state, shallow: true, replace: true };
  expect(goto).toHaveBeenCalledWith(clean, options);
  await screen.unmount();

  appPage.url = new URL(`${path}?rated=1&again=1`, location.origin);
  vi.mocked(connectRatedQueue).mockReturnValueOnce({ cancel });
  const retry = await gamePage(member, [], ranking);
  const retryDialog = retry.getByRole("dialog", { name: "レート戦" });
  await expect
    .element(retryDialog.getByText("相手がそろわなかったので、探し直しています。"))
    .toBeVisible();
  expect(connectRatedQueue).toHaveBeenCalledTimes(2);
  expect(goto).toHaveBeenNthCalledWith(2, clean, options);
});
