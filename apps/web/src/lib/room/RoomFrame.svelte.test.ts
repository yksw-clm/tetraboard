import type { ChatMessage, RoomSnapshot } from "@tetraboard/realtime-api";
import { createRawSnippet } from "svelte";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 画面と同じトークンで確認する。
import "@tetraboard/ui/tokens.css";
import { settings } from "#lib/settings/settings.svelte.ts";
import { soundPlayer } from "#lib/sound/player.ts";
import { settingsKey } from "#lib/settings/read.ts";
import type { PlayerProfile } from "#lib/profile/players.ts";
import { autoAvatar } from "#lib/profile/avatars.ts";
import type { RoomCommand } from "./connection";
import RoomFrame from "./RoomFrame.svelte";
import type { GameView } from "./game-view";

vi.mock("@tetraboard/rating/public", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tetraboard/rating/public")>();
  return { ...actual, isRatedOpen: (id: string) => id === "shogi" };
});

beforeEach(() => {
  vi.spyOn(soundPlayer, "prepare").mockImplementation(() => {});
  vi.spyOn(soundPlayer, "prepareRest").mockImplementation(() => {});
  vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json({}));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.removeItem(settingsKey);
  localStorage.removeItem("tetraboard:rating-prompt");
  sessionStorage.removeItem("rated-elimination:abc:0");
  sessionStorage.removeItem("tetraboard:chat-greeting:abc");
  sessionStorage.removeItem("tetraboard:chat-hidden:abc");
  window.dispatchEvent(
    new StorageEvent("storage", { key: settingsKey, storageArea: localStorage }),
  );
});

const view: GameView = {
  seatCount: 2,
  moves: null,
  header: { title: "対局", subtitle: "", chips: [] },
  waiting: { settings: [], subtitle: "", note: "", ready: "そろいました", startingTime: 0 },
  seats: {
    order: [1, 0],
    badge: createRawSnippet<[number]>((seat) => ({
      render: () => `<span data-test-badge>席 ${seat()}</span>`,
    })),
    notes: [{ kind: "info", label: "パス" }],
  },
  board: {},
  play: { allowResign: false },
  cpuOptions: [],
};

const snapshot: RoomSnapshot = {
  name: "ルーム",
  gameId: "test",
  settings: null,
  hostId: "player0000",
  rated: null,
  tournament: null,
  seatCount: 2,
  seats: [
    { kind: "human", playerId: "player0000" },
    { kind: "human", playerId: "player0001" },
  ],
  status: "playing",
  yourSeat: 0,
  leftSeats: [],
  readySeats: [],
  startsAt: null,
  lastMatch: null,
  disconnectedSeats: [],
  pendingSeats: [0],
  version: "v",
  outcome: null,
  game: null,
};
const props = {
  roomId: "abc",
  ready: true,
  serverTime: 0,
  error: "",
  home: vi.fn<() => void>(),
  join: vi.fn<(seat: number) => void>(),
  send: vi.fn<(command: RoomCommand) => void>(),
};

test("ホストでもレート戦と大会の設定は編集できない", async () => {
  const waiting: RoomSnapshot = { ...snapshot, gameId: "shogi", status: "waiting" };
  const screen = await render(RoomFrame, {
    ...props,
    view,
    snapshot: waiting,
    updateSettings: async () => true,
  });
  const edit = screen.getByRole("button", { name: "設定を変える" });
  await expect.element(edit).toBeVisible();
  await screen.rerender({
    snapshot: {
      ...waiting,
      rated: { aborted: false, saved: false, startDeadline: null, seats: [], result: null },
    },
  });
  await expect.element(edit).not.toBeInTheDocument();
  await screen.rerender({
    snapshot: {
      ...waiting,
      tournament: {
        tournamentId: "winter",
        endsAt: 60_000,
        startDeadline: null,
        aborted: false,
        saved: false,
        youReplaced: false,
      },
    },
  });
  await expect.element(edit).not.toBeInTheDocument();
});

test("対局のメニューからルールを開き、閉じるとメニューにフォーカスが戻る", async () => {
  await page.viewport(375, 548);
  const screen = await render(RoomFrame, {
    ...props,
    view,
    snapshot: { ...snapshot, gameId: "reversi" },
  });
  const menu = screen.getByRole("button", { name: "メニュー" });
  await menu.click();
  await screen.getByRole("button", { name: "ルールと遊び方" }).click();
  const sheet = screen.getByRole("dialog", { name: "リバーシのルールと遊び方" });
  await expect.element(sheet.getByRole("heading", { level: 3, name: "打てる場所" })).toBeVisible();
  const link = sheet.getByRole("link", { name: "ルールと遊び方を新しいタブで開く" });
  await expect.element(link).toHaveAttribute("href", "/games/reversi/rules");
  await expect.element(link).toHaveAttribute("target", "_blank");
  await expect.element(link).toHaveAttribute("rel", "noopener");
  await sheet.getByRole("button", { name: "閉じる" }).click();
  await expect.element(menu).toHaveFocus();
});

test("2 席を上下に並べて箱を省き、対局中だけ席の印を出す", async () => {
  const screen = await render(RoomFrame, {
    ...props,
    view,
    snapshot: { ...snapshot, status: "waiting", pendingSeats: [] },
  });
  expect(soundPlayer.prepare).toHaveBeenCalledOnce();
  const find = (selector: string) => screen.container.querySelector(selector);
  expect(find(".top-card")?.textContent).toContain("ゲスト0000");
  expect(find(".bottom-card")?.textContent).toContain("ゲスト0001");
  expect(find(".left-card, .right-card, [data-room-panel], [data-test-badge]")).toBeNull();
  await screen.rerender({ snapshot });
  expect(find(".top-card")?.textContent).toContain("席 0");
  expect(find(".bottom-card")?.textContent).toContain("席 1");
  expect(find(".top-card")?.textContent).toContain("パス");
  expect(find(".top-card")?.textContent).not.toContain("手番");
  await expect.element(screen.getByRole("status")).toHaveTextContent("自分の番です");
});

test("局面が届くまでは着手音だけを読み、届いてから残りの音を読む", async () => {
  const screen = await render(RoomFrame, { ...props, ready: false, view, snapshot: undefined });
  expect(soundPlayer.prepare).toHaveBeenCalledOnce();
  expect(soundPlayer.prepareRest).not.toHaveBeenCalled();
  await screen.rerender({ ready: true, snapshot });
  expect(soundPlayer.prepareRest).toHaveBeenCalled();
});

test("結果をチーム順に分け、集計と各人の数を表示する", async () => {
  const screen = await render(RoomFrame, {
    ...props,
    view: {
      ...view,
      seats: {
        ...view.seats,
        resultBadge: createRawSnippet<[number]>((seat) => ({
          render: () => `<span>結果の印 ${seat()}</span>`,
        })),
      },
      result: {
        summary: { kind: "neutral", text: "集計しました" },
        draw: false,
        notes: new Map([[0, "時間切れ"]]),
        stats: new Map([
          [0, "8 石"],
          [1, "20 石"],
        ]),
        teams: new Map([
          [0, { label: "黒", stat: "8 石 合計" }],
          [1, { label: "白", stat: "20 石 合計" }],
        ]),
      },
    },
    snapshot: {
      ...snapshot,
      status: "finished",
      pendingSeats: [],
      outcome: {
        detail: null,
        placements: [
          { seat: 0, team: 0, rank: 2 },
          { seat: 1, team: 1, rank: 1 },
        ],
      },
    },
  });
  const dialog = screen.getByRole("dialog", { name: "対局終了" });
  await expect.element(dialog).toBeVisible();
  const lists = [...screen.container.querySelectorAll("dialog ol")];
  expect(lists).toHaveLength(2);
  expect(lists[0]?.firstElementChild?.textContent).toMatch(/白 チーム.*20 石 合計.*勝ち/s);
  expect(lists[0]?.lastElementChild?.textContent).toMatch(/結果の印 1.*ゲスト0001.*20 石/s);
  expect(lists[1]?.firstElementChild?.textContent).toMatch(/黒 チーム.*8 石 合計.*負け/s);
  expect(lists[1]?.lastElementChild?.textContent).toMatch(
    /結果の印 0.*ゲスト0000.*8 石.*時間切れ/s,
  );
  expect(lists[1]?.querySelectorAll("li.mine")).toHaveLength(2);
  expect(lists[1]?.querySelector("li > b")).toBeNull();
  await expect.element(dialog.getByText("負け", { exact: true }).first()).toBeVisible();
});

test("待機中にルームが閉じたら待合せと準備完了ボタンを消す", async () => {
  const screen = await render(RoomFrame, {
    ...props,
    view,
    snapshot: { ...snapshot, status: "waiting", pendingSeats: [] },
  });
  const lobby = screen.getByRole("region", { name: "対局前の席" });
  const start = screen.getByRole("button", { name: "準備完了" });
  await expect.element(lobby).toBeVisible();
  await expect.element(start).toBeVisible();
  await screen.rerender({ closed: true, ready: false });
  await expect.element(lobby).not.toBeInTheDocument();
  await expect.element(start).not.toBeInTheDocument();
  await expect.element(screen.getByRole("button", { name: "友達を呼ぶ" })).not.toBeInTheDocument();
  await expect.element(screen.getByRole("status")).toHaveTextContent("このルームは閉じました。");
});

test("退室の途中は帯に「退室しています…」を出し、退室と準備完了のボタンを押せなくする", async () => {
  const home = vi.fn<() => void>();
  const screen = await render(RoomFrame, {
    ...props,
    home,
    view,
    snapshot: { ...snapshot, status: "waiting", pendingSeats: [] },
  });
  await screen.rerender({ leaving: true, ready: false });
  await expect.element(screen.getByRole("status")).toHaveTextContent("退室しています…");
  await expect.element(screen.getByRole("button", { name: "準備完了" })).toBeDisabled();
  for (const button of screen.getByRole("button", { name: "退室" }).all()) {
    await expect.element(button).toBeDisabled();
  }
  expect(home).not.toHaveBeenCalled();
});

test("接続の数の上限で止まったら、帯に理由とつなぎ直すボタンだけを出す", async () => {
  const reopen = vi.fn<() => void>();
  const screen = await render(RoomFrame, {
    ...props,
    view,
    snapshot: { ...snapshot, status: "waiting", pendingSeats: [] },
  });
  await expect.element(screen.getByRole("button", { name: "準備完了" })).toBeVisible();
  await screen.rerender({ stopped: { reason: "replaced", reopen }, ready: false });
  await expect
    .element(screen.getByRole("status"))
    .toHaveTextContent("ほかの画面でこのルームを開いたため、ここでは止めました。");
  await expect.element(screen.getByRole("button", { name: "準備完了" })).not.toBeInTheDocument();
  await screen.getByRole("button", { name: "ここで開く" }).click();
  expect(reopen).toHaveBeenCalledOnce();
  await screen.rerender({ stopped: { reason: "full", reopen } });
  await expect.element(screen.getByRole("button", { name: "もう一度試す" })).toBeVisible();
});

test("作った直後に共有のシートを一度開き、満室になったら注意の文を更新する", async () => {
  const waiting = { ...snapshot, status: "waiting" as const, pendingSeats: [] };
  const screen = await render(RoomFrame, {
    ...props,
    view,
    snapshot: { ...waiting, seats: [waiting.seats[0]!, null] },
    openShareOnArrival: true,
  });
  const dialog = screen.getByRole("dialog", { name: "友達を呼ぶ" });
  await expect
    .element(dialog.getByText("対局の相手を募集中！ブラウザですぐ遊べます。"))
    .toBeVisible();
  await expect.element(dialog.getByText(location.origin + "/rooms/abc")).toBeVisible();
  await screen.rerender({ snapshot: waiting });
  await expect
    .element(dialog.getByText("席が埋まっているため、今は観戦だけできます。"))
    .toBeVisible();
  await dialog.getByRole("button", { name: "閉じる" }).click();
  await screen.rerender({ snapshot });
  await expect.element(dialog).not.toBeInTheDocument();
  await screen.getByRole("button", { name: "友達を呼ぶ", exact: true }).click();
  await expect.element(dialog.getByText("対局中のため、今は観戦だけできます。")).toBeVisible();
});

test("レート戦の共有シートは観戦に誘う文を出す", async () => {
  const screen = await render(RoomFrame, {
    ...props,
    view,
    snapshot: {
      ...snapshot,
      rated: { aborted: false, saved: false, startDeadline: null, seats: [], result: null },
    },
  });
  await screen.getByRole("button", { name: "観戦に呼ぶ" }).click();
  const dialog = screen.getByRole("dialog", { name: "観戦に呼ぶ" });
  await expect
    .element(dialog.getByText("URL を送ると、友達がこの対局を観戦できます。"))
    .toBeVisible();
  await expect
    .element(dialog.getByText("対局のレート戦を観戦できます。ブラウザですぐ見られます。"))
    .toBeVisible();
  await expect.element(dialog.getByText(/今は観戦だけできます/)).not.toBeInTheDocument();
  await expect.element(dialog.getByRole("link", { name: "X で共有" })).toBeVisible();
});

const finished: RoomSnapshot = {
  ...snapshot,
  status: "finished",
  pendingSeats: [],
  outcome: {
    detail: null,
    placements: [
      { seat: 0, rank: 1 },
      { seat: 1, rank: 2 },
    ],
  },
};
const resultView: GameView = {
  ...view,
  result: {
    summary: { kind: "neutral", text: "対局が終わりました" },
    draw: false,
    notes: new Map(),
  },
};

test("レート戦の秒読みで対局者を紹介し、開始後は CPU の札を開ける", async () => {
  await page.viewport(375, 548);
  const rated: RoomSnapshot = {
    ...snapshot,
    gameId: "shogi",
    status: "waiting",
    startsAt: 4000,
    seats: [snapshot.seats[0]!, { kind: "cpu", level: { rated: "example" } }],
    rated: {
      aborted: false,
      saved: false,
      startDeadline: 5000,
      seats: [
        { rating: 1523, games: 2, record: { matches: 412, wins: 121 } },
        { rating: 1550, games: null },
      ],
      result: null,
    },
  };
  const orientedView = { ...view, seats: { ...view.seats, order: [0, 1] } };
  const screen = await render(RoomFrame, { ...props, view: orientedView, snapshot: rated });
  const intro = screen.getByRole("region", { name: "対局者の紹介" });
  await expect.element(intro.getByRole("timer")).toHaveTextContent("4 秒後に始まります");
  await expect.element(intro.getByText("認定中 2/5局")).toBeVisible();
  await expect.element(intro.getByText("412局")).toBeVisible();
  await expect.element(intro.getByText("勝利 121回")).toBeVisible();
  await expect.element(intro.getByText(/撃破/)).not.toBeInTheDocument();
  await expect.element(intro.getByText("1550")).toBeVisible();
  expect(screen.container.querySelector(".lobby")).toBeNull();
  await screen.rerender({ serverTime: 1100 });
  await expect.element(intro.getByRole("timer")).toHaveTextContent("3 秒後に始まります");
  expect(screen.container.querySelector("header")?.inert).toBe(false);
  // 切れた・止まった・始まりの時刻を過ぎたときは、紹介も操作の止めも残さない。
  await screen.rerender({ ready: false });
  await expect.element(intro).not.toBeInTheDocument();
  expect(screen.container.querySelector("[inert]")).toBeNull();
  await screen.rerender({ ready: true, stopped: { reason: "replaced", reopen: () => {} } });
  await expect.element(intro).not.toBeInTheDocument();
  expect(screen.container.querySelector("[inert]")).toBeNull();
  await screen.rerender({ stopped: undefined, serverTime: 4000 });
  await expect.element(intro).not.toBeInTheDocument();
  expect(screen.container.querySelector("[inert]")).toBeNull();
  // 秒読みの前（ほかの対局者を待つ間）も、レート戦では準備完了を出さない（ADR 0121 の決定 2）。
  await screen.rerender({ snapshot: { ...rated, startsAt: null } });
  await expect.element(screen.getByText("対局者がそろうと始まります")).toBeVisible();
  await expect
    .element(screen.getByRole("button", { name: "準備完了", exact: true }))
    .not.toBeInTheDocument();
  await screen.rerender({ snapshot: { ...rated, status: "playing", startsAt: null } });
  await expect.element(intro).not.toBeInTheDocument();
  await screen.getByRole("button", { name: "CPU（CPU）", exact: true }).click();
  const menu = screen.getByRole("group", { name: "プレイヤー" });
  await expect.element(menu.getByText("レート戦の CPU")).toBeVisible();
  await expect.element(menu.getByText("1550")).toBeVisible();
  await expect.element(menu.getByRole("link")).not.toBeInTheDocument();
  expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).includes("/rating?"))).toBe(false);
});

test("四人将棋のレート戦では紹介・席札・手番・カード・結果に同じ CPU 名を出す", async () => {
  await page.viewport(390, 664);
  const rated: RoomSnapshot = {
    ...snapshot,
    gameId: "four-shogi",
    seatCount: 4,
    status: "waiting",
    startsAt: 4000,
    seats: [
      snapshot.seats[0]!,
      { kind: "cpu", level: { rated: "four-shogi-rated-3-v1" } },
      { kind: "cpu", level: { rated: "four-shogi-rated-3-v1" } },
      { kind: "cpu", level: { rated: "four-shogi-rated-5-v1" } },
    ],
    pendingSeats: [2],
    rated: {
      aborted: false,
      saved: false,
      startDeadline: null,
      result: null,
      seats: [
        { rating: 1700, games: 10, record: { matches: 412, wins: 121, knockouts: 389 } },
        { rating: 1500, games: null },
        { rating: 1500, games: null },
        { rating: 1600, games: null },
      ],
    },
  };
  const screen = await render(RoomFrame, {
    ...props,
    view: {
      ...view,
      seatCount: 4,
      seats: { order: [0, 1, 2, 3], notes: [] },
      result: {
        summary: { kind: "loss", cause: "resigned", loser: 0, winner: { seat: 2 }, fallback: "" },
        notes: new Map(),
        draw: false,
      },
    },
    snapshot: rated,
  });
  const intro = screen.getByRole("region", { name: "対局者の紹介" });
  await expect.element(intro.getByText(/^ヨツメ 2\s*（CPU）$/)).toBeVisible();
  await expect.element(intro.getByText("優勝 121回")).toBeVisible();
  await expect.element(intro.getByText("撃破 389人")).toBeVisible();
  await screen.rerender({ snapshot: { ...rated, status: "playing", startsAt: null } });
  for (const name of ["ヨツメ 1", "ヨツメ 2", "カコイ 3"]) {
    await expect.element(screen.getByText(name, { exact: true })).toBeVisible();
  }
  await expect.element(screen.getByText("ヨツメ 2さんの番です")).toBeVisible();
  const trigger = screen.getByRole("button", { name: "ヨツメ 2（CPU）", exact: true });
  await trigger.click();
  const menu = screen.getByRole("group", { name: "プレイヤー" });
  await expect.element(menu.getByText("ヨツメ 2", { exact: true })).toBeVisible();
  await trigger.click();
  await screen.rerender({
    snapshot: {
      ...rated,
      status: "finished",
      startsAt: null,
      pendingSeats: [],
      outcome: {
        detail: null,
        placements: [
          { seat: 2, rank: 1 },
          { seat: 0, rank: 2 },
        ],
      },
    },
  });
  const result = screen.getByRole("dialog", { name: "対局終了" });
  await expect.element(result.getByText("ヨツメ 2", { exact: true })).toBeVisible();
  await expect.element(result.getByText(/ヨツメ 2さんの勝ちです/)).toBeVisible();
});

test("ふつうの対局は札を開いたときだけレートを取得し、結果が出るまでメニューを保つ", async () => {
  await page.viewport(390, 664);
  const opponent = "player0001";
  const url = `/api/players/${opponent}/rating?game=shogi`;
  let ratingResponse = new Response(null, { status: 429 });
  const fetchMock = vi
    .mocked(fetch)
    .mockImplementation(async (input) => (input === url ? ratingResponse : Response.json({})));
  const ratedRequests = () => fetchMock.mock.calls.filter(([input]) => input === url);
  const ordinary = { ...snapshot, gameId: "shogi" };
  const screen = await render(RoomFrame, {
    ...props,
    view: { ...resultView, seats: { ...view.seats, order: [0, 1] } },
    snapshot: ordinary,
    initialPlayers: new Map([
      [
        opponent,
        {
          name: "対局相手",
          avatar: { kind: "preset" as const, id: autoAvatar(opponent) },
          handle: null,
          deleted: false,
        },
      ],
    ]),
  });
  const trigger = screen.getByRole("button", { name: "対局相手", exact: true });
  const menu = screen.getByRole("group", { name: "プレイヤー" });
  await expect.element(trigger).toBeVisible();
  expect(ratedRequests()).toHaveLength(0);
  await trigger.click();
  await expect.element(menu.getByRole("link")).toBeVisible();
  await expect.poll(() => ratedRequests().length).toBe(1);
  await expect.element(menu.getByText("認定中 2/5局")).not.toBeInTheDocument();
  await userEvent.keyboard("{Escape}");
  await expect.element(menu).not.toBeInTheDocument();
  ratingResponse = Response.json({ rating: 1530, games: 2 });
  await trigger.click();
  await expect.element(menu.getByText("認定中 2/5局")).toBeVisible();
  await screen.rerender({ snapshot: { ...ordinary, pendingSeats: [1] } });
  await expect.element(menu.getByRole("link")).toHaveAttribute("target", "_blank");
  await userEvent.keyboard("{Escape}");
  await expect.element(trigger).toHaveAttribute("aria-expanded", "false");
  await trigger.click();
  await expect.element(menu.getByText("認定中 2/5局")).toBeVisible();
  expect(ratedRequests()).toHaveLength(2);
  await screen.rerender({ snapshot: { ...finished, gameId: "shogi" } });
  const result = screen.getByRole("dialog", { name: "対局終了" });
  await expect.element(result).toBeVisible();
  await expect.element(menu).not.toBeInTheDocument();
  await result.getByRole("button", { name: "対局相手", exact: true }).click();
  await expect.element(result.getByRole("link", { name: "プレイヤーページを見る" })).toBeVisible();
  await expect.element(result.getByText("認定中 2/5局")).not.toBeInTheDocument();
  expect(ratedRequests()).toHaveLength(2);
});

test("閉じたルームの注記を結果のシートと開き直したシートに出す", async () => {
  const screen = await render(RoomFrame, { ...props, view: resultView, snapshot: finished });
  const dialog = screen.getByRole("dialog", { name: "対局終了" });
  const note = dialog.getByText("このルームは閉じました。");
  await expect.element(note).not.toBeInTheDocument();
  await screen.rerender({ closed: true, ready: false });
  await expect.element(note).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(dialog).not.toBeInTheDocument();
  await screen.getByRole("button", { name: "結果を見る" }).click();
  await expect.element(note).toBeVisible();
});

test("結果を開いたまま上のバーから通報と退室ができる", async () => {
  await page.viewport(375, 548);
  const home = vi.fn<() => void>();
  const screen = await render(RoomFrame, { ...props, home, view: resultView, snapshot: finished });
  const result = screen.getByRole("dialog", { name: "対局終了" });
  await expect.element(result).toBeVisible();
  expect(screen.container.querySelector("main")?.inert).toBe(true);
  expect(screen.container.querySelector("aside")?.inert).toBe(true);
  await screen.getByRole("button", { name: "メニュー", exact: true }).click();
  await screen.getByRole("button", { name: "通報", exact: true }).click();
  await expect.element(screen.getByRole("dialog", { name: "通報する" })).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(result).toBeVisible();
  await screen.getByRole("button", { name: "退室", exact: true }).click();
  expect(home).toHaveBeenCalledOnce();
});

test("対局中の脱落していない参加者は、確認してから退室する", async () => {
  await page.viewport(1280, 800);
  const home = vi.fn<() => void>();
  const screen = await render(RoomFrame, { ...props, home, view, snapshot });
  const exit = screen.getByRole("button", { name: "退室", exact: true });
  const dialog = screen.getByRole("dialog", { name: "退室しますか？" });
  await exit.click();
  await expect.element(dialog.getByText("対局中に退室すると、負けになります。")).toBeVisible();
  expect(home).not.toHaveBeenCalled();
  await dialog.getByRole("button", { name: "戻る" }).click();
  expect(home).not.toHaveBeenCalled();
  await exit.click();
  await dialog.getByRole("button", { name: "退室する" }).click();
  expect(home).toHaveBeenCalledOnce();
});

test.each(["waiting", "out", "spectator"] as const)("%s では確認なしで退室する", async (kind) => {
  await page.viewport(1280, 800);
  const home = vi.fn<() => void>();
  const screen = await render(RoomFrame, {
    ...props,
    home,
    view:
      kind === "out"
        ? {
            ...view,
            seats: {
              ...view.seats,
              notes: [{ kind: "out", label: "脱落", message: "脱落しました" }],
            },
          }
        : view,
    snapshot: {
      ...snapshot,
      status: kind === "waiting" ? "waiting" : "playing",
      yourSeat: kind === "spectator" ? null : 0,
    },
  });
  await screen.getByRole("button", { name: "退室", exact: true }).click();
  expect(home).toHaveBeenCalledOnce();
  await expect
    .element(screen.getByRole("dialog", { name: "退室しますか？" }))
    .not.toBeInTheDocument();
});

test("レート戦の脱落シートは一度だけ開き、狭い席札の名前と時計を収める", async () => {
  await page.viewport(375, 548);
  const name = "ゆうぐれ盤面研究会の四人将棋係";
  const playing: GameView = {
    ...view,
    seatCount: 4,
    board: { panel: createRawSnippet(() => ({ render: () => "<div></div>" })) },
    seats: {
      order: [0, 1, 2, 3],
      notes: [],
      clock: {
        remainingMs: [30000, 30000, 30000, 30000],
        running: null,
        timeControl: { byoyomiMs: 30000 },
      },
    },
  };
  const live: RoomSnapshot = {
    ...snapshot,
    gameId: "four-shogi",
    seatCount: 4,
    seats: [
      ...snapshot.seats,
      { kind: "cpu", level: { rated: "tier" } },
      { kind: "cpu", level: 1 },
    ],
    rated: { aborted: false, saved: false, startDeadline: null, seats: [], result: null },
  };
  const screen = await render(RoomFrame, {
    ...props,
    view: playing,
    snapshot: live,
    initialPlayers: new Map<string, PlayerProfile>([
      [
        "player0000",
        {
          name,
          handle: null,
          deleted: false,
          avatar: { kind: "preset", id: "a7e7ab0a-0001-4000-8000-000000000001" },
        },
      ],
    ]),
  });
  const card = screen.container.querySelector(".bottom-card")!;
  const label = card.querySelector(".name .label")!;
  const range = document.createRange();
  range.selectNodeContents(label);
  const lines = [...range.getClientRects()].filter(({ width }) => width > 0);
  expect(label.textContent?.trim()).toBe(name);
  expect(lines).toHaveLength(2);
  expect(lines[1]!.bottom).toBeLessThanOrEqual(
    card.querySelector(".line")!.getBoundingClientRect().top + 2,
  );
  expect(card.querySelector(".line")?.textContent).toMatch(/手番\s*00:30/);

  const eliminated: GameView = {
    ...playing,
    seats: {
      ...playing.seats,
      notes: [{ kind: "out", label: "投了", message: "投了しました", rank: 4 }],
    },
  };
  await screen.rerender({ view: eliminated, snapshot: { ...live, pendingSeats: [1] } });
  const dialog = screen.getByRole("dialog", { name: "脱落しました" });
  await expect.element(dialog.getByText("4位")).toBeVisible();
  await expect.element(dialog.getByText(/残りの 3 人/)).toBeVisible();
  // 「ロビーへ」は、席の人の退室（ヘッダーの退室と同じ流れ）を通る。
  const homeCalls = props.home.mock.calls.length;
  await dialog.getByRole("button", { name: "ロビーへ" }).click();
  expect(props.home).toHaveBeenCalledTimes(homeCalls + 1);
  await dialog.getByRole("button", { name: "観戦を続ける" }).click();
  await screen.rerender({ snapshot: { ...live, pendingSeats: [2], version: "next" } });
  await expect.element(dialog).not.toBeInTheDocument();
  await screen.unmount();
  const reconnected = await render(RoomFrame, { ...props, view: eliminated, snapshot: live });
  await expect
    .element(reconnected.getByRole("dialog", { name: "脱落しました" }))
    .not.toBeInTheDocument();
});

test("レート戦の結果は保存を待って本人の順位を出し、除外に変わればレートを消す", async () => {
  await page.viewport(375, 548);
  const url = "/api/rated/reversi/standing?games=6";
  let reads = 0;
  vi.mocked(fetch).mockImplementation(async (input) => {
    if (input !== url) return Response.json({});
    reads++;
    return Response.json({ saved: true, rank: 4, beforeRank: 8 });
  });
  const rated: NonNullable<RoomSnapshot["rated"]> = {
    aborted: false,
    saved: false,
    startDeadline: null,
    seats: [
      { rating: 1500, games: 5 },
      { rating: 1500, games: 4 },
    ],
    result: {
      excluded: false,
      changes: [
        { rating: 1510, games: 6 },
        { rating: 1490, games: 5 },
      ],
    },
  };
  const ratedFinish: RoomSnapshot = {
    ...snapshot,
    gameId: "reversi",
    status: "finished",
    pendingSeats: [],
    rated,
    outcome: {
      detail: null,
      placements: [
        { seat: 0, rank: 1 },
        { seat: 1, rank: 2 },
      ],
    },
  };
  const screen = await render(RoomFrame, {
    ...props,
    snapshot: ratedFinish,
    view: {
      ...view,
      result: { summary: { kind: "neutral", text: "終局" }, draw: false, notes: new Map() },
    },
  });
  const dialog = screen.getByRole("dialog", { name: "対局終了" });
  await expect.element(dialog.getByRole("status")).toHaveTextContent("結果を保存しています…");
  await expect.element(dialog.getByRole("list").getByText("+10", { exact: true })).toBeVisible();
  await expect.element(dialog.getByText("−10", { exact: true })).not.toBeInTheDocument();
  await expect
    .element(dialog.getByRole("link", { name: "もう一度マッチング" }))
    .toHaveAttribute("href", "/games/reversi?rated=1");
  expect(reads).toBe(0);
  await screen.rerender({
    snapshot: { ...ratedFinish, rated: { ...rated, saved: true } },
  });
  await expect.element(dialog.getByRole("status")).toHaveTextContent("ランキング 8位 → 4位");
  await screen.rerender({
    snapshot: { ...ratedFinish, rated: { ...rated, saved: true }, version: "next" },
  });
  expect(reads).toBe(1);
  await screen.rerender({
    snapshot: { ...ratedFinish, rated: { ...rated, saved: true, result: { excluded: true } } },
  });
  await expect.element(dialog.getByText("1510", { exact: true })).not.toBeInTheDocument();
  await expect.element(dialog.getByText("+10", { exact: true })).not.toBeInTheDocument();

  vi.mocked(fetch).mockImplementation(async (input) =>
    input === url ? new Response(null, { status: 503 }) : Response.json({}),
  );
  await screen.rerender({
    snapshot: { ...ratedFinish, rated: { ...rated, saved: true } },
  });
  await expect
    .element(dialog.getByRole("link", { name: "順位はランキングのページで確かめられます" }))
    .toHaveAttribute("href", "/games/reversi/ranking?type=rating");
});

test("自分の発言とチャットを見ている間はトーストを出さない", async () => {
  await page.viewport(1280, 800);
  const screen = await render(RoomFrame, {
    ...props,
    view,
    snapshot,
    chatPlayerId: "player0000",
    recentChat: [],
  });
  const message: ChatMessage = {
    id: "first",
    playerId: "player0001",
    seat: 1,
    sentAt: 123,
    kind: "text",
    text: "こんにちは",
  };
  const toast = screen.getByRole("button", { name: /^チャットを開く:/ });
  await screen.rerender({ recentChat: [message] });
  await expect.element(toast).not.toBeInTheDocument();
  await screen.getByRole("tab", { name: "棋譜" }).click();
  await screen.rerender({
    recentChat: [{ ...message, id: "own", playerId: "player0000", seat: 0 }],
  });
  await expect.element(toast).not.toBeInTheDocument();
  await screen.rerender({ recentChat: [{ ...message, id: "next" }] });
  await expect.element(toast).toBeVisible();
  const toastButton = toast.element() as HTMLButtonElement;
  // 呼ぶ側が条件付きの部品を外しても、閉じる動きが始まることを確かめる。
  toastButton.style.setProperty("--dur-base", "200ms");
  const outro = vi.fn<() => void>();
  toastButton.addEventListener("outrostart", outro);
  await toast.click();
  expect(outro).toHaveBeenCalledOnce();
  await expect
    .element(screen.getByRole("tab", { name: "チャット" }))
    .toHaveAttribute("aria-selected", "true");
  await expect.element(toast).not.toBeInTheDocument();
});

test("隠した送り手の新着ではトーストを出さない", async () => {
  await page.viewport(1280, 800);
  sessionStorage.setItem("tetraboard:chat-hidden:abc", '["player0001"]');
  const screen = await render(RoomFrame, {
    ...props,
    view,
    snapshot,
    chatPlayerId: "player0000",
  });
  await screen.getByRole("tab", { name: "棋譜" }).click();
  const message: ChatMessage = {
    id: "hidden",
    playerId: "player0001",
    seat: 1,
    sentAt: 123,
    kind: "text",
    text: "こんにちは",
  };
  const toast = screen.getByRole("button", { name: /^チャットを開く:/ });
  await screen.rerender({ recentChat: [message] });
  await expect.element(toast).not.toBeInTheDocument();
  await screen.rerender({ recentChat: [{ ...message, id: "next", playerId: "player0002" }] });
  await expect.element(toast).toBeVisible();
});

test("あいさつを送れてから印を付け、対局が終わると文を切り替える", async () => {
  await page.viewport(1280, 800);
  const stamp = vi.fn<(id: string) => boolean>().mockReturnValueOnce(false).mockReturnValue(true);
  const screen = await render(RoomFrame, { ...props, view, snapshot, stamp });
  const start = screen.getByRole("button", { name: "よろしくお願いします", exact: true });
  await start.click();
  expect(stamp).toHaveBeenCalledWith("greeting_start");
  await expect.element(start).toBeEnabled();
  await start.click();
  await expect
    .element(screen.getByRole("button", { name: "よろしくお願いします（送りました）" }))
    .toBeDisabled();
  await screen.rerender({ snapshot: finished });
  const end = screen.getByRole("button", { name: "ありがとうございました", exact: true });
  await end.click();
  expect(stamp).toHaveBeenLastCalledWith("greeting_end");
  await expect.element(start).toBeEnabled();
});

test("引いたプロフィールを席の札とチャットに出す", async () => {
  await page.viewport(1280, 800);
  const profile = {
    name: "みかん",
    avatar: { kind: "preset", id: "a7e7ab0a-0001-4000-8000-000000000001" },
    handle: null,
    deleted: false,
  } as const;
  const fetchMock = vi.mocked(fetch);
  fetchMock.mockResolvedValueOnce(Response.json({ player0000: profile }));
  const screen = await render(RoomFrame, {
    ...props,
    view,
    snapshot,
    initialPlayers: new Map([["player0001", { ...profile, name: "すずめ" }]]),
    messages: [
      {
        id: "profile-chat",
        kind: "text",
        playerId: "player0000",
        seat: 0,
        sentAt: 0,
        text: "こんにちは",
      },
    ],
  });
  await expect
    .poll(() => screen.container.querySelector(".top-card")?.textContent)
    .toContain(profile.name);
  expect(screen.container.querySelector(".top-card img")?.getAttribute("src")).toBe(
    "/avatars/v1/shogi-smile.webp",
  );
  await expect
    .element(screen.getByRole("list", { name: "チャットのログ" }).getByText(profile.name))
    .toBeVisible();
  expect(fetchMock).toHaveBeenCalledExactlyOnceWith("/api/players?ids=player0000");
});

test("練習では本人名と棋譜・ルームのタブを出し、共有・チャット・通報・王冠を隠す", async () => {
  await page.viewport(1280, 800);
  const home = vi.fn<() => void>();
  const screen = await render(RoomFrame, {
    ...props,
    home,
    view,
    snapshot: {
      ...snapshot,
      hostId: "practice-host",
      rated: null,
      tournament: null,
      seats: [snapshot.seats[0]!, { kind: "cpu", level: 1 }],
    },
    chat: () => true,
    practice: { player: { name: "プレイヤー" }, rematch: () => {} },
    record: createRawSnippet(() => ({ render: () => "<p>手の一覧</p>" })),
  });
  await expect.element(screen.getByRole("heading", { name: "CPU と練習" })).toBeVisible();
  await expect.element(screen.getByText("プレイヤー", { exact: true })).toBeVisible();
  for (const name of ["友達を呼ぶ", "チャット", "通報"]) {
    await expect.element(screen.getByRole("button", { name, exact: true })).not.toBeInTheDocument();
  }
  expect(screen.container.querySelector(".crown")).toBeNull();
  expect(
    [...screen.container.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent?.trim()),
  ).toEqual(["棋譜"]);
  await expect.element(screen.getByText("手の一覧", { exact: true })).toBeInTheDocument();
  await screen.getByRole("button", { name: "退室", exact: true }).click();
  const dialog = screen.getByRole("dialog", { name: "退室しますか？" });
  await expect.element(dialog).toBeVisible();
  expect(home).not.toHaveBeenCalled();
  await dialog.getByRole("button", { name: "退室する" }).click();
  expect(home).toHaveBeenCalledOnce();
});

test.each([375, 1280])("%ipx の練習のメニューは音量を戻せて、通報は表示しない", async (width) => {
  await page.viewport(width, 700);
  settings.setSound("low");
  const screen = await render(RoomFrame, {
    ...props,
    view,
    snapshot,
    practice: { player: { name: "プレイヤー" }, rematch: () => {} },
  });
  const menu = screen.getByRole("button", { name: "メニュー", exact: true });
  await menu.click();
  await expect
    .element(screen.getByRole("button", { name: "通報", exact: true }))
    .not.toBeInTheDocument();
  await screen.getByRole("button", { name: "効果音をオフにする" }).click();
  expect(localStorage.getItem(settingsKey)).toBe('{"sound":"off"}');
  await menu.click();
  await screen.getByRole("button", { name: "効果音をオンにする" }).click();
  expect(localStorage.getItem(settingsKey)).toBe('{"sound":"low"}');
});

test("再接続を基準に戻し、自分の番の時計だけを鳴らして手番が変わると止める", async () => {
  const play = vi.spyOn(soundPlayer, "play").mockImplementation(() => {});
  const stop = vi.spyOn(soundPlayer, "stopClock");
  const timed = {
    ...view,
    seats: {
      ...view.seats,
      clock: {
        remainingMs: [6000, 6000],
        running: { seat: 0, since: 0 },
        timeControl: { byoyomiMs: 0 },
      },
    },
  };
  const screen = await render(RoomFrame, {
    ...props,
    snapshot,
    view: { ...timed, moves: 1 },
  });
  await screen.rerender({ serverTime: 1000 });
  expect(play).toHaveBeenLastCalledWith(["clock"], 5000);
  await screen.rerender({
    snapshot: { ...snapshot, pendingSeats: [1], version: "v2" },
    view: { ...timed, moves: 3 },
  });
  expect(stop).toHaveBeenCalledOnce();
  expect(play).toHaveBeenLastCalledWith(["move"]);

  await screen.rerender({ ready: false });
  await screen.rerender({
    ready: true,
    snapshot: { ...snapshot, version: "v3" },
    view: { ...timed, moves: 4 },
  });
  expect(play.mock.calls.filter(([names]) => names.length > 0)).toEqual([
    [["clock"], 5000],
    [["move"]],
  ]);
});

test.each([
  [true, [["start"]]],
  [false, []],
])(
  "練習のもう一局（%s）では、対局中から始まる最初の状態で開始の音を鳴らす",
  async (rematched, expected) => {
    const play = vi.spyOn(soundPlayer, "play").mockImplementation(() => {});
    await render(RoomFrame, {
      ...props,
      view: { ...view, moves: 0 },
      snapshot,
      practice: { player: { name: "プレイヤー" }, rematch: () => {}, rematched },
    });
    expect(play.mock.calls.filter(([names]) => names.length > 0)).toEqual(
      expected.map((names) => [names]),
    );
  },
);

test("練習の結果を閉じると帯から次の対局を始められる", async () => {
  const rematch = vi.fn<() => void>();
  const screen = await render(RoomFrame, {
    ...props,
    view: resultView,
    snapshot: finished,
    practice: { player: { name: "プレイヤー" }, rematch },
  });
  await screen.getByRole("dialog").getByRole("button", { name: "閉じる" }).click();
  await expect.element(screen.getByRole("button", { name: "結果を見る" })).toBeVisible();
  await screen.getByRole("button", { name: "対局を始める" }).click();
  expect(rematch).toHaveBeenCalledOnce();
});

test("着席を断られたときは帯に対局へ戻るボタンを表示する", async () => {
  const onclick = vi.fn<() => void>();
  const screen = await render(RoomFrame, {
    ...props,
    view,
    snapshot: { ...snapshot, status: "waiting", yourSeat: null },
    error: "ほかの対局を指しています",
    returnAction: { label: "対局へ戻る", onclick },
  });
  await expect.element(screen.getByText("ほかの対局を指しています")).toBeVisible();
  await screen.getByRole("button", { name: "対局へ戻る" }).click();
  expect(onclick).toHaveBeenCalledOnce();
});

test("大会の待合せは準備完了を表示せず、観戦に招待できる", async () => {
  const tournament = {
    tournamentId: "winter",
    endsAt: 60_000,
    startDeadline: 30_000,
    aborted: false,
    saved: false,
    youReplaced: false,
  };
  const waiting: RoomSnapshot = { ...snapshot, status: "waiting", hostId: null, tournament };
  const screen = await render(RoomFrame, { ...props, view, snapshot: waiting });
  await expect.element(screen.getByText("対局者がそろうと始まります")).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "準備完了" })).not.toBeInTheDocument();
  await expect
    .element(screen.getByRole("button", { name: "外す", exact: true }))
    .not.toBeInTheDocument();
  await screen.getByRole("banner").getByRole("button", { name: "観戦に呼ぶ" }).click();
  const dialog = screen.getByRole("dialog", { name: "観戦に呼ぶ" });
  await expect
    .element(dialog.getByText("対局の大会を観戦できます。ブラウザですぐ見られます。"))
    .toBeVisible();
  await dialog.getByRole("button", { name: "閉じる" }).click();
  await screen.rerender({ snapshot: { ...waiting, tournament: { ...tournament, aborted: true } } });
  await expect.element(screen.getByText("対局を取りやめました")).toBeVisible();
  await expect
    .element(screen.getByRole("link", { name: "次の対局へ" }))
    .toHaveAttribute("href", "/tournaments/next/winter");
  await screen.rerender({
    snapshot: {
      ...waiting,
      status: "playing",
      yourSeat: null,
      tournament: { ...tournament, youReplaced: true },
    },
  });
  await expect
    .element(screen.getByRole("link", { name: "次の対局へ" }))
    .toHaveAttribute("href", "/tournaments/next/winter");
});

test("バッジは保存後の対象局だけで読み、結果を開き直しても読み直さない", async () => {
  await page.viewport(375, 548);
  const outcome = {
    detail: null,
    placements: [
      { seat: 0, rank: 1 },
      { seat: 1, rank: 2 },
    ],
  };
  const finishedMatch = { ...snapshot, gameId: "four-shogi", status: "finished", outcome } as const;
  const fetchBadges = vi.mocked(fetch).mockImplementation(async () =>
    Response.json({
      gameId: "four-shogi",
      badges: [{ kind: "tournaments", tier: 1, count: 1 }],
    }),
  );
  const requests = () =>
    fetchBadges.mock.calls.filter(([path]) => path === "/api/rooms/abc/badges");
  const screen = await render(RoomFrame, {
    ...props,
    snapshot: finishedMatch,
    view: {
      ...view,
      result: { summary: { kind: "neutral", text: "終局" }, draw: false, notes: new Map() },
    },
  });
  const dialog = screen.getByRole("dialog", { name: "対局終了" });
  await expect.element(dialog).toBeVisible();
  expect(requests()).toHaveLength(0);

  await screen.rerender({ matchSaved: true, snapshot: { ...finishedMatch, yourSeat: null } });
  expect(requests()).toHaveLength(0);
  await screen.rerender({
    snapshot: { ...finishedMatch, seats: [snapshot.seats[0]!, { kind: "cpu", level: 1 }] },
  });
  expect(requests()).toHaveLength(0);
  await screen.rerender({
    snapshot: {
      ...finishedMatch,
      outcome: {
        ...outcome,
        placements: outcome.placements.map((placement, team) => ({ ...placement, team })),
      },
    },
  });
  expect(requests()).toHaveLength(0);
  await screen.rerender({
    snapshot: finishedMatch,
    practice: {
      player: {
        name: "あなた",
        avatar: {
          kind: "preset",
          id: autoAvatar("practice"),
        },
      },
      rematch: () => {},
    },
  });
  expect(requests()).toHaveLength(0);

  await screen.rerender({
    practice: undefined,
    snapshot: {
      ...finishedMatch,
      seats: [snapshot.seats[0]!, { kind: "cpu", level: 1 }],
      tournament: {
        tournamentId: "winter",
        endsAt: 0,
        startDeadline: null,
        aborted: false,
        saved: true,
        youReplaced: false,
      },
    },
  });
  await expect
    .element(dialog.getByRole("button", { name: /バッジを獲得 四人将棋 大会参加 星1/ }))
    .toBeVisible();
  await dialog.getByRole("button", { name: "閉じる" }).click();
  await screen.getByRole("button", { name: "結果を見る" }).click();
  await expect
    .element(dialog.getByRole("button", { name: /バッジを獲得 四人将棋 大会参加 星1/ }))
    .toBeVisible();
  expect(requests()).toHaveLength(1);
});

test("3 局目の練習で結果を閉じ、ゲストとして星とひとことを送る", async () => {
  localStorage.setItem(
    "tetraboard:rating-prompt",
    JSON.stringify({ v: 1, count: 2, shown: false }),
  );
  const screen = await render(RoomFrame, {
    ...props,
    view: resultView,
    snapshot,
    practice: { player: { name: "自分" }, rematch: vi.fn<() => void>() },
  });
  await screen.rerender({
    snapshot: {
      ...finished,
      gameId: "shogi",
      seats: [snapshot.seats[0]!, { kind: "cpu", level: 1 }],
    },
  });
  await screen.getByRole("dialog").getByRole("button", { name: "閉じる" }).click();
  const region = screen.getByRole("region", { name: "遊び心地の評価" });
  await expect.element(region).toBeVisible();
  const requests = vi
    .mocked(fetch)
    .mockClear()
    .mockResolvedValueOnce(new Response(null, { status: 401 }))
    .mockResolvedValueOnce(new Response(null, { status: 201 }))
    .mockResolvedValueOnce(Response.json({ id: "saved" }, { status: 201 }));
  await region.getByRole("radio", { name: "星 4" }).click();
  await expect.element(region.getByText("星 4（よい）を送りました")).toBeVisible();
  expect(requests.mock.calls.map(([url]) => url)).toEqual([
    "/api/feedback",
    "/api/session/guest",
    "/api/feedback",
  ]);
  expect(JSON.parse(String(requests.mock.calls[2]?.[1]?.body))).toMatchObject({
    kind: "rating",
    rating: 4,
    gameId: "shogi",
    withCpu: true,
    matchKind: "practice",
    page: location.pathname,
  });
  await expect
    .element(region.getByRole("textbox"))
    .toHaveAccessibleDescription(
      /星とひとことは、ブラウザの種類、画面の大きさ、このページの場所と一緒に送ります。/,
    );
  await region.getByRole("textbox").fill(" 楽しい ");
  await region.getByRole("button", { name: "ひとことを送る" }).click();
  expect(requests).toHaveBeenLastCalledWith(
    "/api/feedback/saved",
    expect.objectContaining({ method: "PATCH", body: JSON.stringify({ body: "楽しい" }) }),
  );
  await expect.element(region.getByText("ありがとうございます！")).toBeVisible();
});

test("終局後の読み込みと観戦は数えず、次の対局の秒読みで評価を閉じる", async () => {
  const key = "tetraboard:rating-prompt";
  const progress = JSON.stringify({ v: 1, count: 2, shown: false });
  localStorage.setItem(key, progress);
  const screen = await render(RoomFrame, { ...props, view: resultView, snapshot: finished });
  await screen.rerender({ snapshot: { ...snapshot, yourSeat: null } });
  await screen.rerender({ snapshot: { ...finished, yourSeat: null } });
  expect(localStorage.getItem(key)).toBe(progress);
  await screen.rerender({ snapshot });
  await screen.rerender({ snapshot: finished });
  await screen.getByRole("dialog").getByRole("button", { name: "閉じる" }).click();
  const region = screen.getByRole("region", { name: "遊び心地の評価" });
  await expect.element(region).toBeVisible();
  await screen.rerender({ snapshot: { ...snapshot, status: "waiting", startsAt: 1000 } });
  await expect.element(region).not.toBeInTheDocument();
  expect(JSON.parse(localStorage.getItem(key)!)).toEqual({ v: 1, count: 3, shown: true });
});

test("大会も数え、次のルームの結果を閉じるまで評価を待つ", async () => {
  const key = "tetraboard:rating-prompt";
  localStorage.setItem(key, JSON.stringify({ v: 1, count: 2, shown: false }));
  const tournament = {
    tournamentId: "winter",
    endsAt: 60000,
    startDeadline: 30000,
    aborted: false,
    saved: true,
    youReplaced: false,
  };
  const screen = await render(RoomFrame, {
    ...props,
    view: resultView,
    snapshot: { ...snapshot, tournament },
  });
  await screen.rerender({ snapshot: { ...finished, tournament } });
  const closeResult = screen.getByRole("dialog").getByRole("button", { name: "閉じる" });
  await closeResult.click();
  expect(JSON.parse(localStorage.getItem(key)!)).toEqual({ v: 1, count: 3, shown: false });
  await screen.rerender({ snapshot });
  await screen.rerender({ snapshot: finished });
  await closeResult.click();
  const region = screen.getByRole("region", { name: "遊び心地の評価" });
  await expect.element(region).toBeVisible();
  vi.mocked(fetch)
    .mockResolvedValueOnce(new Response(null, { status: 429 }))
    .mockRejectedValueOnce(new Error());
  const star = region.getByRole("radio", { name: "星 5" });
  await star.click();
  await expect
    .element(region.getByRole("alert"))
    .toHaveTextContent("送る回数が上限に達しました。時間をおいてください。");
  await star.click();
  await expect
    .element(region.getByRole("alert"))
    .toHaveTextContent("送れませんでした。もう一度押してください。");
  await userEvent.keyboard("{Escape}");
  await expect.element(region).not.toBeInTheDocument();
});

const lastMatch = {
  outcome: {
    placements: [
      { seat: 0, rank: 1 },
      { seat: 1, rank: 2 },
    ],
    detail: null,
  },
  players: snapshot.seats.filter((player) => player !== null),
  yourSeat: 0,
  publicId: "abcdefghij",
};
test("終局の共有は保存を待ち、待機に戻っても結果を送り、ルームの募集に切り替えられる", async () => {
  const screen = await render(RoomFrame, {
    ...props,
    view,
    snapshot: {
      ...snapshot,
      gameId: "shogi",
      status: "finished",
      outcome: lastMatch.outcome,
      lastMatch: { ...lastMatch, publicId: null },
    },
  });
  await screen.getByRole("button", { name: "共有", exact: true }).click();
  const dialog = screen.getByRole("dialog", { name: "共有" });
  await expect.element(dialog.getByRole("radio", { name: "この対局の結果" })).toBeChecked();
  const text = "将棋で勝ちました！🏆";
  await expect.element(dialog.getByText(text)).toBeVisible();
  await expect.element(dialog.getByRole("status")).toHaveTextContent("棋譜を保存しています…");
  await expect.element(dialog.getByRole("button", { name: "結果を X で共有" })).toBeDisabled();
  const copy = dialog.getByRole("button", { name: "棋譜の URL をコピー" });
  await expect.element(copy).toBeDisabled();
  const waiting = { ...snapshot, gameId: "shogi", status: "waiting" as const, lastMatch };
  await screen.rerender({ snapshot: waiting });
  const url = location.origin + "/matches/abcdefghij";
  await expect.element(dialog.getByText(url)).toBeVisible();
  await expect.element(copy).toBeEnabled();
  const post = dialog.getByRole("link", { name: "結果を X で共有" });
  await expect
    .element(post)
    .toHaveAttribute("href", "https://x.com/intent/post?" + new URLSearchParams({ text, url }));
  await dialog.getByRole("radio", { name: "ルームに呼ぶ" }).click();
  await expect
    .element(dialog.getByText("対局の相手を募集中！ブラウザですぐ遊べます。"))
    .toBeVisible();
  await expect.element(dialog.getByText(location.origin + "/rooms/abc")).toBeVisible();
  await expect.element(dialog.getByRole("link", { name: "X で募集" })).toBeVisible();
  await screen.rerender({ snapshot });
  await expect.element(screen.getByRole("dialog")).not.toBeInTheDocument();
});
test("待機に戻ったあとの観戦者には棋譜だけを案内する", async () => {
  const screen = await render(RoomFrame, {
    ...props,
    view,
    snapshot: {
      ...snapshot,
      gameId: "shogi",
      status: "waiting",
      lastMatch: { ...lastMatch, yourSeat: null },
    },
  });
  await screen.getByRole("button", { name: "共有", exact: true }).click();
  const dialog = screen.getByRole("dialog", { name: "共有" });
  await expect.element(dialog.getByText("棋譜の URL を送ります。")).toBeVisible();
  await expect
    .element(dialog.getByText("将棋の対局を観戦しました。棋譜で振り返れます。"))
    .toBeVisible();
});

const waiting: RoomSnapshot = {
  ...snapshot,
  status: "waiting",
  pendingSeats: [],
  seats: [snapshot.seats[0]!, null],
};
const guestArrived: RoomSnapshot = { ...waiting, seats: snapshot.seats };
const ratedWaiting: RoomSnapshot = {
  ...waiting,
  rated: { aborted: false, saved: false, startDeadline: null, seats: [], result: null },
};

function noticeBrowser(permission: NotificationPermission = "granted") {
  const requestPermission = vi
    .fn<() => Promise<NotificationPermission>>()
    .mockResolvedValue(permission);
  vi.stubGlobal("Notification", { permission, requestPermission });
  vi.stubGlobal("PushManager", function PushManager() {});
  const close = vi.fn<() => void>();
  const showNotification = vi
    .fn<ServiceWorkerRegistration["showNotification"]>()
    .mockResolvedValue(undefined);
  const getNotifications = vi
    .fn<(options: GetNotificationOptions) => Promise<{ close: () => void }[]>>()
    .mockResolvedValue([{ close }]);
  const getRegistration = vi.spyOn(navigator.serviceWorker, "getRegistration").mockResolvedValue({
    active: {},
    showNotification,
    getNotifications,
  } as unknown as ServiceWorkerRegistration);
  const visibilityState = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  function visibility(value: DocumentVisibilityState) {
    visibilityState.mockReturnValue(value);
    document.dispatchEvent(new Event("visibilitychange"));
  }
  return {
    requestPermission,
    getRegistration,
    showNotification,
    getNotifications,
    close,
    visibility,
  };
}

test("非表示中に来た参加者の数をタブに出し、戻ると元の名前に戻す", async ({ onTestFinished }) => {
  const original = document.title;
  onTestFinished(() => {
    document.title = original;
  });
  const base = "対局のルーム | TetraBoard";
  document.title = base;
  const browser = noticeBrowser("default");
  const fourSeatView = { ...view, seatCount: 4, seats: { ...view.seats, order: [1, 2, 3, 0] } };
  const before = { ...waiting, seatCount: 4, seats: [...waiting.seats, null, null] };
  const one = { ...before, seats: [...snapshot.seats, null, null] };
  const two: RoomSnapshot = {
    ...one,
    seats: [...snapshot.seats, { kind: "human", playerId: "player0002" }, null],
  };
  const screen = await render(RoomFrame, { ...props, view: fourSeatView, snapshot: before });
  browser.visibility("hidden");
  await screen.rerender({ snapshot: one });
  expect(document.title).toBe("(1) 参加者が来ました");
  await screen.rerender({ snapshot: two });
  expect(document.title).toBe("(2) 参加者が来ました");
  await screen.rerender({ snapshot: before });
  expect(document.title).toBe(base);
  await screen.rerender({ snapshot: two });
  expect(document.title).toBe("(2) 参加者が来ました");
  await screen.rerender({ snapshot: { ...two, status: "playing" } });
  await screen.rerender({ snapshot: { ...one, status: "playing" } });
  expect(document.title).toBe("(2) 参加者が来ました");
  browser.visibility("visible");
  expect(document.title).toBe(base);
});

test("ホストでない着席者にも非表示中の参加者をタブに出す", async () => {
  const base = document.title;
  const browser = noticeBrowser("default");
  const before = { ...waiting, yourSeat: 1, seats: [null, snapshot.seats[1]!] };
  const screen = await render(RoomFrame, { ...props, view, snapshot: before });
  browser.visibility("hidden");
  await screen.rerender({ snapshot: { ...guestArrived, yourSeat: 1 } });
  expect(document.title).toBe("(1) 参加者が来ました");
  browser.visibility("visible");
  expect(document.title).toBe(base);
});

test.each([
  { reason: "表示中", hidden: false },
  { reason: "CPU の参加", seats: [waiting.seats[0]!, { kind: "cpu" as const, level: 1 }] },
  { reason: "観戦者", fields: { yourSeat: null } },
  { reason: "レート戦", fields: { rated: ratedWaiting.rated } },
])("$reason ではタブに参加者を出さない", async ({ hidden = true, seats, fields }) => {
  const base = document.title;
  const browser = noticeBrowser("default");
  const screen = await render(RoomFrame, { ...props, view, snapshot: { ...waiting, ...fields } });
  if (hidden) browser.visibility("hidden");
  await screen.rerender({
    snapshot: { ...guestArrived, seats: seats ?? guestArrived.seats, ...fields },
  });
  expect(document.title).toBe(base);
});

test("CPU を入れるメニューに戦績についての文を出す", async () => {
  const screen = await render(RoomFrame, {
    ...props,
    view: { ...view, cpuOptions: [{ level: 1, label: "よわい" }] },
    snapshot: waiting,
  });
  await screen.getByRole("button", { name: "CPU を入れる" }).click();
  await expect.element(screen.getByText("CPU が入った対局は戦績に数えません")).toBeVisible();
});

test("非表示中に満席と開始を知らせ、戻ると同じタグの通知を閉じる", async () => {
  const browser = noticeBrowser();
  settings.setRoomNotice(true);
  const screen = await render(RoomFrame, { ...props, view, snapshot: waiting });
  browser.visibility("hidden");
  await screen.rerender({ snapshot: guestArrived });
  await expect.poll(() => browser.showNotification.mock.calls.length).toBe(1);
  expect(browser.showNotification).toHaveBeenCalledWith("2人そろいました", {
    body: "準備完了を押すと始まります。",
    tag: "room-abc",
    renotify: true,
    icon: "/apple-touch-icon.png",
    data: { url: location.pathname },
  });
  await screen.rerender({ snapshot: { ...guestArrived, readySeats: [0] } });
  await screen.rerender({ snapshot });
  await expect.poll(() => browser.showNotification.mock.calls.length).toBe(2);
  expect(browser.showNotification).toHaveBeenLastCalledWith(
    "対局が始まりました",
    expect.objectContaining({ tag: "room-abc" }),
  );
  await screen.rerender({ snapshot: waiting });
  await screen.rerender({ snapshot: guestArrived });
  browser.visibility("visible");
  await expect.poll(() => browser.close.mock.calls.length).toBe(1);
  expect(browser.getNotifications).toHaveBeenCalledWith({ tag: "room-abc" });
  expect(browser.showNotification).toHaveBeenCalledTimes(2);
});

test.each([
  { reason: "表示中", hidden: false },
  { reason: "ホスト以外", before: { yourSeat: null } },
  { reason: "設定オフ", enabled: false },
  { reason: "許可なし", permission: "default" as const },
  { reason: "レート戦", before: { rated: ratedWaiting.rated } },
])(
  "$reason のルームは通知しない",
  async ({ hidden = true, enabled = true, permission, before }) => {
    const browser = noticeBrowser(permission);
    settings.setRoomNotice(enabled);
    const screen = await render(RoomFrame, { ...props, view, snapshot: { ...waiting, ...before } });
    if (hidden) browser.visibility("hidden");
    await screen.rerender({ snapshot: { ...guestArrived, ...before } });
    expect(browser.getRegistration).not.toHaveBeenCalled();
  },
);

test("ホストの通知ボタンは先に許可を聞いてから登録し、オンを表示する", async () => {
  const browser = noticeBrowser("default");
  browser.requestPermission.mockResolvedValue("granted");
  const screen = await render(RoomFrame, { ...props, view, snapshot: waiting });
  const button = screen.getByRole("button", { name: "人が来たら通知" });
  await expect.element(button).toHaveAttribute("aria-pressed", "false");
  await button.click();
  const on = screen.getByRole("button", { name: "通知：オン" });
  await expect.element(on).toHaveAttribute("aria-pressed", "true");
  expect(browser.requestPermission).toHaveBeenCalledBefore(browser.getRegistration);
  await expect.element(screen.getByText(/このタブは閉じないでください/u)).toBeVisible();
  await on.click();
  await expect.element(button).toHaveAttribute("aria-pressed", "false");
  await screen.rerender({ snapshot: { ...waiting, yourSeat: null } });
  await expect.element(button).not.toBeInTheDocument();
});

test("許可が拒否されていてもホストは押して案内を確認できる", async () => {
  const browser = noticeBrowser("denied");
  const screen = await render(RoomFrame, { ...props, view, snapshot: waiting });
  const button = screen.getByRole("button", { name: "人が来たら通知" });
  await button.click();
  await expect.element(screen.getByText(/ブラウザの設定で許可してください/u)).toBeVisible();
  await expect.element(button).toHaveAttribute("aria-pressed", "false");
  expect(browser.getRegistration).not.toHaveBeenCalled();
});
