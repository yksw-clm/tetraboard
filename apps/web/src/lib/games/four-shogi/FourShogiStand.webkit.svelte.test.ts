import { expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import type { RoomSnapshot } from "@tetraboard/realtime-api";
import RoomView from "#lib/room/RoomView.svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 実際のレイアウトと同じトークンを使う。
import "@tetraboard/ui/tokens.css";

// 駒台の太さ・長さと盤の大きさは、CSS の calc の割り算、round()、コンテナクエリの単位で決まる
// （ADR 0020）。ブラウザで効き方が分かれやすいので、描いた大きさで確かめる。
const transport = vi.hoisted(() => ({
  snapshot: undefined as ((snapshot: RoomSnapshot, offset: number) => void) | undefined,
}));
vi.mock("$app/navigation", () => ({ goto: vi.fn<() => void>() }));
vi.mock("#lib/room/connection.ts", () => ({
  connectRoom: (
    _roomId: string,
    events: { snapshot: typeof transport.snapshot; connected: (ready: boolean) => void },
  ) => {
    transport.snapshot = (snapshot, offset) => {
      events.snapshot?.(snapshot, offset);
      events.connected(true);
    };
    return { close: vi.fn<() => void>() };
  },
}));
const hand = { rook: 1, gold: 2, silver: 1, pawn: 3 };
const playing: RoomSnapshot = {
  name: "ルーム",
  gameId: "four-shogi",
  settings: null,
  hostId: "player0000",
  rated: null,
  tournament: null,
  seatCount: 4,
  seats: [
    { kind: "human", playerId: "player0000" },
    { kind: "cpu", level: 1 },
    { kind: "cpu", level: 2 },
    { kind: "cpu", level: 3 },
  ],
  status: "playing",
  yourSeat: 0,
  leftSeats: [],
  readySeats: [],
  startsAt: null,
  lastMatch: null,
  disconnectedSeats: [],
  pendingSeats: [0],
  version: "playing",
  outcome: null,
  game: {
    mode: "singles",
    sides: ["south", "west", "north", "east"],
    turn: "south",
    board: [],
    eliminations: [],
    drawProposals: [],
    // 北は金を持っていない（詰めて並べる）
    hands: { south: hand, west: hand, north: { ...hand, gold: 0 }, east: hand },
    legalActions: [],
    forbiddenActions: [],
    clock: {
      timeControl: { mainMs: 300000, byoyomiMs: 30000 },
      remainingMs: [300000, 300000, 300000, 300000],
      running: null,
    },
  },
};

test.each([
  [390, 664],
  [375, 548],
  [1024, 768],
  [1280, 800],
  [1440, 900],
])("%ix%i で引分の印と 10 分以上の時計を、手番の札でも札に収める", async (width, height) => {
  await page.viewport(width, height);
  const screen = await render(RoomView, { roomId: "abc" });
  transport.snapshot?.(
    {
      ...playing,
      seats: [0, 1, 2, 3].map((seat) => ({ kind: "human", playerId: `player000${seat}` })),
      // 手番の南と、手番でない西が提案中。時計は 10 分以上の幅にする。
      game: {
        ...(playing.game as object),
        drawProposals: ["south", "west"],
        clock: {
          timeControl: { mainMs: 3600000, byoyomiMs: 30000 },
          remainingMs: [3599000, 3599000, 3599000, 3599000],
          running: null,
        },
      },
    },
    0,
  );
  await expect.element(screen.getByRole("button", { name: "提案を取り消す" })).toBeVisible();
  const notes = screen.container.querySelectorAll(".chip.note");
  expect(notes).toHaveLength(2);
  for (const note of notes) {
    const card = note.closest(".card")!;
    const range = document.createRange();
    range.selectNodeContents(card.querySelector(".clock .label")!);
    const style = getComputedStyle(card);
    const innerRight =
      card.getBoundingClientRect().right -
      parseFloat(style.paddingRight) -
      parseFloat(style.borderRightWidth);
    expect(range.getBoundingClientRect().right).toBeLessThanOrEqual(innerRight + 0.5);
  }
  expect(document.documentElement.scrollWidth).toBe(innerWidth);
});

test.each([
  [1440, 900, 627],
  [1024, 768, 376],
  [390, 664, 377],
  [375, 548, 279],
])("%ix%i で駒台の駒を盤上の駒と同じ大きさにする", async (width, height, boardSize) => {
  await page.viewport(width, height);
  const screen = await render(RoomView, { roomId: "abc" });
  transport.snapshot?.(playing, 0);
  await expect.element(screen.getByRole("button", { name: "歩 3枚" }).first()).toBeVisible();
  const board = screen.container.querySelector("[data-room-board]")!.getBoundingClientRect();
  expect(board.width).toBe(boardSize);
  const piece = (board.width * 0.88) / 9.44;
  const stands = [...screen.container.querySelectorAll(".shogi-stand")];
  expect(stands).toHaveLength(4);
  for (const stand of stands) {
    const box = stand.getBoundingClientRect();
    for (const button of stand.querySelectorAll("button")) {
      const rect = button.getBoundingClientRect();
      expect(rect.width).toBeCloseTo(piece, 0);
      expect(rect.left >= box.left && rect.right <= box.right).toBe(true);
      expect(rect.top >= box.top && rect.bottom <= box.bottom).toBe(true);
    }
  }
  expect(document.documentElement.scrollWidth).toBe(innerWidth);
  // 時計は札の中に収める（手番の印と並んで入らないときは文字を小さくする）
  for (const card of screen.container.querySelectorAll(".card")) {
    const range = document.createRange();
    range.selectNodeContents(card.querySelector(".clock .label")!);
    expect(range.getBoundingClientRect().right).toBeLessThan(
      card.getBoundingClientRect().right - 4,
    );
  }
});

// 駒台の駒は歩・銀・金・飛の順に、持っていない種類を詰めて、持ち主の手前の側から並べる。
const all = ["歩 3枚", "銀 1枚", "金 2枚", "飛車 1枚"];
const north = ["歩 3枚", "銀 1枚", "飛車 1枚"];
test.each([
  [1440, 900, { bottom: "left", left: "top", top: "right", right: "top" }],
  [375, 548, { bottom: "left", left: "right", top: "right", right: "left" }],
] as const)("%ix%i で駒台の駒を決まった順と向きに並べる", async (width, height, edges) => {
  await page.viewport(width, height);
  const screen = await render(RoomView, { roomId: "abc" });
  transport.snapshot?.(playing, 0);
  await expect.element(screen.getByRole("button", { name: "歩 3枚" }).first()).toBeVisible();
  const order = (position: keyof typeof edges) => {
    const edge = edges[position];
    const place = (button: Element) => {
      const rect = button.getBoundingClientRect();
      return edge === "right" ? -rect.right : rect[edge];
    };
    return [...screen.container.querySelectorAll(`.${position}-stand button`)]
      .toSorted((a, b) => place(a) - place(b))
      .map((button) => button.getAttribute("aria-label"));
  };
  expect(order("bottom")).toEqual(all);
  expect(order("left")).toEqual(all);
  expect(order("top")).toEqual(north);
  expect(order("right")).toEqual(all);
});

test("PC では駒台を持ち駒 4 種類が入る長さにし、札のすぐ隣に置く", async () => {
  await page.viewport(1440, 900);
  const screen = await render(RoomView, { roomId: "abc" });
  transport.snapshot?.(playing, 0);
  await expect.element(screen.getByRole("button", { name: "歩 3枚" }).first()).toBeVisible();
  const rect = (selector: string) =>
    screen.container.querySelector(selector)!.getBoundingClientRect();
  const length = (rect(".board").width * 4) / 9.44 + 14;
  const gap = 8;
  expect(rect(".top-stand").width).toBeCloseTo(length, 0);
  expect(rect(".top-stand").left - rect(".top-card").right).toBe(gap);
  expect(rect(".right-stand").height).toBeCloseTo(length, 0);
  expect(rect(".right-stand").top - rect(".right-card").bottom).toBe(gap);
  expect(rect(".left-card").top - rect(".left-stand").bottom).toBe(gap);
  expect(rect(".bottom-card").left - rect(".bottom-stand").right).toBe(gap);
});
