import { pieces } from "@tetraboard/shogi-ui/assets";
import { createRawSnippet } from "svelte";
import { expect, test, vi } from "vitest";
import { commands, page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { autoAvatar } from "#lib/profile/avatars.ts";
import RoomStage from "./RoomStage.svelte";
import type { GameView } from "./game-view";
import type { Chair } from "./presentation";

vi.mock(import("#lib/images/recovery.ts"), async (importOriginal) => {
  const recovery = await importOriginal();
  return {
    ...recovery,
    recoverImages: (options) => recovery.recoverImages({ ...options, delays: [10, 20, 40] }),
  };
});

const view: GameView = {
  seatCount: 4,
  moves: null,
  header: { title: "対局", subtitle: "", chips: [] },
  waiting: { settings: [], subtitle: "", note: "", ready: "", startingTime: 0 },
  seats: { order: [], notes: [] },
  board: {},
  play: { allowResign: false },
  cpuOptions: [],
};
const player = {
  name: "四つ葉",
  accountId: "player01",
  handle: "clover_4",
  host: false,
  avatar: { kind: "preset" as const, id: autoAvatar("player01") },
  connected: true,
};
const chairs: Chair[] = [
  { ...player, kind: "other" },
  { ...player, kind: "other", name: "退会したプレイヤー", deleted: true },
  { kind: "cpu", level: 2 },
  { ...player, kind: "other", name: "旧版の記録の相手", recordOnly: true },
];

test.each(["new-tab", "same-tab"] as const)(
  "札のメニューで公開ページを開く（%s）",
  async (playerLinks) => {
    const status = createRawSnippet(() => ({ render: () => "<span></span>" }));
    const screen = await render(RoomStage, { view, chairs, serverTime: 0, status, playerLinks });
    await expect
      .element(screen.getByRole("button", { name: /退会したプレイヤー|CPU|旧版の記録の相手/ }))
      .not.toBeInTheDocument();
    await screen.getByRole("button", { name: "四つ葉" }).click();
    const menu = screen.getByRole("group", { name: "プレイヤー" });
    await expect.element(menu.getByText("@clover_4")).toBeVisible();
    const link = menu.getByRole("link", { name: "プレイヤーページを見る" });
    await expect.element(link).toHaveAttribute("href", "/users/player01");
    expect(link.element().getAttribute("target")).toBe(playerLinks === "new-tab" ? "_blank" : null);
    expect(link.element().getAttribute("rel")).toBe(playerLinks === "new-tab" ? "noopener" : null);
  },
);

test("自分の札にはボタンがなく、押してもメニューは開かない", async () => {
  const status = createRawSnippet(() => ({ render: () => "<span></span>" }));
  const screen = await render(RoomStage, {
    view,
    chairs: [{ ...player, kind: "self" }, ...chairs.slice(1)],
    serverTime: 0,
    status,
    playerLinks: "new-tab",
  });
  const own = screen.getByText("四つ葉", { exact: true });
  await expect.element(own).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "四つ葉" })).not.toBeInTheDocument();
  await own.click();
  await expect.element(screen.getByRole("group", { name: "プレイヤー" })).not.toBeInTheDocument();
});

// 焦点と読み上げの順は DOM の順で決まる。見た目の順（上の行から、同じ行では左から）と合わせる（TB-87）。
const names = ["自分", "左", "上", "右"];
const stand = { 0: "自分", 90: "左", 180: "上", 270: "右" } as const;
function renderFourSeats() {
  const status = createRawSnippet(() => ({ render: () => "<span></span>" }));
  const panel = createRawSnippet((angle: () => 0 | 90 | 180 | 270) => ({
    render: () => `<button type="button">${stand[angle()]}の歩</button>`,
  }));
  const board = createRawSnippet(() => ({ render: () => "<span></span>" }));
  const lobby = createRawSnippet(() => ({ render: () => "<span></span>" }));
  return render(RoomStage, {
    view: { ...view, board: { render: board, panel } },
    chairs: names.map((name) => ({ ...player, kind: "other" as const, name })),
    serverTime: 0,
    status,
    lobby,
  });
}

test.each([
  [
    390,
    664,
    ["左", "上", "左の駒台", "上の駒台", "盤", "板", "自分の駒台", "右の駒台", "自分", "右"],
  ],
  [
    1280,
    800,
    ["上", "上の駒台", "左の駒台", "左", "盤", "板", "右", "右の駒台", "自分の駒台", "自分"],
  ],
])("%ix%i で 4 席の札・駒台・盤・待合せの板を見た目の順に置く", async (width, height, expected) => {
  await page.viewport(width, height);
  const screen = await renderFourSeats();
  await expect.element(screen.getByText("右", { exact: true })).toBeVisible();
  const order = [...screen.container.querySelectorAll(".stage > :not(span)")].map((element) =>
    element.matches("[data-room-card]")
      ? names.find((name) => element.textContent?.includes(name))
      : element.matches("[data-room-panel]")
        ? element.getAttribute("aria-label")
        : element.matches(".board")
          ? "盤"
          : "板",
  );
  expect(order).toEqual(expected);
  // 駒台の駒は、持ち主の名前の付いた組の中で読み上げる。
  await expect
    .element(
      screen.getByRole("group", { name: "左の駒台" }).getByRole("button", { name: "左の歩" }),
    )
    .toBeInTheDocument();
});

test("幅 1024px をまたいで順を切り替えても、動いた駒台の駒から焦点を外さない", async () => {
  await page.viewport(390, 664);
  const screen = await renderFourSeats();
  const button = screen.getByRole("button", { name: "左の歩" });
  (button.element() as HTMLElement).focus();
  await page.viewport(1280, 800);
  await expect
    .poll(() => screen.container.querySelector(".stage > *")?.className)
    .toContain("top-card");
  await expect.element(button).toHaveFocus();
  await page.viewport(390, 664);
  await expect
    .poll(() => screen.container.querySelector(".stage > *")?.className)
    .toContain("left-card");
  await expect.element(button).toHaveFocus();
});

test("盤のある画面が出ているあいだだけ、ページの金の枠を止める", async () => {
  const status = createRawSnippet(() => ({ render: () => "<span></span>" }));
  const screen = await render(RoomStage, { view, chairs, serverTime: 0, status });
  expect(document.documentElement.hasAttribute("data-ring-still")).toBe(true);
  await screen.unmount();
  expect(document.documentElement.hasAttribute("data-ring-still")).toBe(false);
});

test("駒が読めない間は盤を止め、ボタンで読み直せたら戻す", async () => {
  await page.viewport(375, 548);
  const url = new URL(pieces, location.href);
  url.searchParams.set("t", "room-stage");
  await commands.failRequests(url.href, 4);
  try {
    const status = createRawSnippet(() => ({ render: () => "<span></span>" }));
    const board = createRawSnippet(() => ({
      render: () =>
        `<svg><image href="${url.href.replaceAll("&", "&amp;")}" width="20" height="20"></image></svg>`,
    }));
    const screen = await render(RoomStage, {
      view: { ...view, board: { render: board } },
      chairs,
      serverTime: 0,
      status,
    });
    const notice = screen.getByRole("status");
    const boardBox = screen.container.querySelector(".board")!;
    await expect.element(notice.getByText("駒の絵を読み込めませんでした")).toBeVisible();
    expect(boardBox.hasAttribute("inert")).toBe(true);
    const bounds = boardBox.getBoundingClientRect();
    const overlay = notice.element().getBoundingClientRect();
    expect(overlay.toJSON()).toEqual(bounds.toJSON());

    await notice.getByRole("button", { name: "もう一度読み込む" }).click();
    await expect.element(notice).not.toBeInTheDocument();
    expect(boardBox.hasAttribute("inert")).toBe(false);
    expect(await commands.requestCount(url.href)).toBe(5);
  } finally {
    await commands.stopFailing(url.href);
  }
});
