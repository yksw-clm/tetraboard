import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { createRawSnippet } from "svelte";
import { render } from "vitest-browser-svelte";
import RoomFrame from "./RoomFrame.svelte";
import type { GameView } from "./game-view";
// oxlint-disable-next-line import/no-unassigned-import -- 実際のレイアウトと同じトークンを使う。
import "@tetraboard/ui/tokens.css";

const view: GameView = {
  seatCount: 4,
  header: { title: "対局", subtitle: "", chips: [] },
  waiting: { subtitle: "", note: "", ready: "", startingTime: 0 },
  seats: { order: [], notes: [] },
  board: {},
  play: { allowResign: false },
  cpuOptions: [],
};
const props = {
  roomId: "abc",
  ready: false,
  serverTime: 0,
  error: "",
  home: () => {},
  join: () => {},
  send: () => {},
};

// calc() と round() の結果を描いた盤の大きさで確かめる（ADR 0019）。
test.each([
  [375, 548, 352],
  [390, 664, 378],
  [1440, 900, 632],
  [1280, 800, 504],
])("%ix%i で箱のない 4 席の盤を %ipx にする", async (width, height, boardSize) => {
  await page.viewport(width, height);
  const screen = await render(RoomFrame, { ...props, view });
  expect(screen.container.querySelector(".board")?.getBoundingClientRect().width).toBe(boardSize);
});

test.each([
  [375, 548, 352],
  [1024, 900, 632],
])("%ix%i で上下の札を盤の列に置く", async (width, height, boardSize) => {
  await page.viewport(width, height);
  const screen = await render(RoomFrame, { ...props, view: { ...view, seatCount: 2 } });
  const rect = (selector: string) =>
    screen.container.querySelector(selector)!.getBoundingClientRect();
  const board = rect(".board");
  expect(board.width).toBe(boardSize);
  const top = rect(".top-card");
  const bottom = rect(".bottom-card");
  expect(top.left).toBe(board.left);
  expect(top.bottom).toBeLessThan(board.top);
  expect(bottom.right).toBe(board.right);
  expect(bottom.top).toBeGreaterThan(board.bottom);
  const cardWidth = width < 1024 ? boardSize : 184;
  expect(top.width).toBe(cardWidth);
  expect(bottom.width).toBe(cardWidth);
});

test.each([
  [375, 548],
  [1024, 900],
])("%ix%i で 2 席の待合せの板を盤に収める", async (width, height) => {
  await page.viewport(width, height);
  const screen = await render(RoomFrame, {
    ...props,
    ready: true,
    view: {
      ...view,
      seatCount: 2,
      waiting: { ...view.waiting, note: "石の色（黒・白）は始めるときに抽選で決まります。" },
    },
    snapshot: {
      name: "リバーシのルーム",
      gameId: "reversi",
      settings: null,
      status: "waiting",
      seatCount: 2,
      seats: [{ kind: "human", playerId: "host" }, null],
      hostId: "host",
      yourSeat: 0,
      leftSeats: [],
      disconnectedSeats: [],
      pendingSeats: [],
      game: null,
      version: "waiting",
      outcome: null,
    },
  });
  const rect = (selector: string) =>
    screen.container.querySelector(selector)!.getBoundingClientRect();
  const board = rect(".board");
  const lobby = rect(".lobby");
  expect(lobby.height).toBeLessThan(350);
  expect(lobby.height).toBe(rect(".lobby .panel").height);
  expect(lobby.top).toBeGreaterThan(rect(".top-card").bottom);
  expect(lobby.bottom).toBeLessThan(rect(".bottom-card").top);
  expect(lobby.top + lobby.height / 2).toBeCloseTo(board.top + board.height / 2, 0);
  expect(lobby.left + lobby.width / 2).toBeCloseTo(board.left + board.width / 2, 0);
});

// 帯のボタン（play.actions）はどのゲームでも渡せる。スマホの帯を高くするのは枠なので、
// 駒台のない 4 席のゲームでも帯が札に重ならないことを確かめる（ADR 0037 の決定 5）。
test("375x548 で 4 席のゲームが帯にボタンを渡すと、帯を 72px にして札に重ねない", async () => {
  await page.viewport(375, 548);
  const screen = await render(RoomFrame, {
    ...props,
    ready: true,
    view: {
      ...view,
      board: { render: createRawSnippet(() => ({ render: () => "<div></div>" })) },
      play: { allowResign: true, actions: [{ label: "提案する", onclick: () => {} }] },
    },
    snapshot: {
      name: "ルーム",
      gameId: "four-reversi",
      settings: null,
      status: "playing",
      seatCount: 4,
      seats: [
        { kind: "human", playerId: "host" },
        { kind: "human", playerId: "p1" },
        { kind: "human", playerId: "p2" },
        { kind: "human", playerId: "p3" },
      ],
      hostId: "host",
      yourSeat: 0,
      leftSeats: [],
      disconnectedSeats: [],
      pendingSeats: [0],
      game: null,
      version: "playing",
      outcome: null,
    },
  });
  await expect.element(screen.getByRole("button", { name: "提案する" })).toBeVisible();
  const rect = (selector: string) =>
    screen.container.querySelector(selector)!.getBoundingClientRect();
  const status = rect(".status");
  expect(status.height).toBe(72);
  expect(status.bottom).toBe(548);
  expect(status.top).toBeGreaterThanOrEqual(rect(".bottom-card").bottom);
  expect(status.top).toBeGreaterThanOrEqual(rect(".left-card").bottom);
  expect(document.documentElement.scrollHeight).toBe(548);
});
