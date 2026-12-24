import { createRawSnippet } from "svelte";
import type { RoomSnapshot } from "@tetraboard/realtime-api";
import { autoAvatar } from "#lib/profile/avatars.ts";
import { expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 画面と同じトークンで確認する。
import "@tetraboard/ui/tokens.css";
import RoomFrame from "./RoomFrame.svelte";
import ResultSheet from "./ResultSheet.svelte";
import type { RoomCommand } from "./connection";
import type { GameView } from "./game-view";
import type { Chair } from "./presentation";

const view: GameView = {
  seatCount: 2,
  moves: null,
  header: { title: "対局", subtitle: "", chips: [] },
  waiting: { settings: [], subtitle: "", note: "", ready: "", startingTime: 0 },
  seats: { order: [0, 1], notes: [] },
  board: {},
  play: { allowResign: false },
  cpuOptions: [],
  result: {
    summary: { kind: "neutral", text: "対局が終わりました" },
    draw: false,
    notes: new Map(),
  },
};
const snapshot: RoomSnapshot = {
  name: "ルーム",
  gameId: "test",
  settings: null,
  hostId: "host",
  rated: null,
  tournament: null,
  seatCount: 2,
  seats: [null, null],
  status: "playing",
  yourSeat: null,
  leftSeats: [],
  readySeats: [],
  startsAt: null,
  lastMatch: null,
  disconnectedSeats: [],
  pendingSeats: [],
  game: null,
  version: "v",
  outcome: null,
};

test("PC の結果は非モーダルのまま画面の中央に出る", async () => {
  await page.viewport(1280, 800);
  const screen = await render(ResultSheet, {
    modal: false,
    keyboard: false,
    outcome: {
      detail: null,
      placements: [
        { seat: 0, rank: 1 },
        { seat: 1, rank: 2 },
      ],
    },
    reason: "投了",
    draw: false,
    notes: new Map(),
    chairs: [
      { kind: "cpu", level: 1 },
      { kind: "cpu", level: 1 },
    ],
    ownSeat: 0,
    close: vi.fn<() => void>(),
  });
  const dialog = screen.getByRole("dialog").element();
  expect(dialog.matches(":modal")).toBe(false);
  const box = dialog.getBoundingClientRect();
  expect(Math.abs(box.left + box.width / 2 - 640)).toBeLessThan(1);
  expect(Math.abs(box.top + box.height / 2 - 400)).toBeLessThan(1);
});

test("結果シートは自動表示とクリックでは枠を出さず、Enter では閉じるボタンに焦点を置く", async () => {
  await page.viewport(375, 548);
  const screen = await render(RoomFrame, {
    roomId: "abc",
    view,
    snapshot,
    ready: true,
    serverTime: 0,
    error: "",
    home: vi.fn<() => void>(),
    join: vi.fn<(seat: number) => void>(),
    send: vi.fn<(command: RoomCommand) => void>(),
  });
  const dialog = screen.getByRole("dialog", { name: "対局終了" });
  const close = dialog.getByRole("button", { name: "閉じる" });
  const trigger = screen.getByRole("button", { name: "結果を見る" });

  async function expectContentFocus() {
    await expect.element(dialog).toBeVisible();
    const focused = document.activeElement;
    expect(dialog.element().contains(focused)).toBe(true);
    expect(focused?.matches("a, button")).toBe(false);
  }

  await screen.rerender({
    snapshot: {
      ...snapshot,
      status: "finished",
      outcome: {
        detail: null,
        placements: [
          { seat: 0, rank: 1 },
          { seat: 1, rank: 2 },
        ],
      },
    },
  });
  await expectContentFocus();
  await expect.poll(() => dialog.element().getBoundingClientRect().bottom).toBe(548);
  const sheet = dialog.element().getBoundingClientRect();
  expect(sheet.left).toBe(0);
  expect(sheet.width).toBe(375);
  const scrim = screen.container.querySelector(".scrim")!.getBoundingClientRect();
  expect(scrim.top).toBe(48);
  expect(scrim.bottom).toBe(548);
  async function closeSheet() {
    const panel = dialog.element();
    await close.click();
    await expect.poll(() => panel.isConnected).toBe(false);
  }
  await closeSheet();

  await trigger.click();
  await expectContentFocus();
  await closeSheet();

  (trigger.element() as HTMLElement).focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(close).toHaveFocus();
});

test("2 人用と 4 人用の結果表で数と結果の列がそろい、注記があっても短い名前は縮まない", async () => {
  await page.viewport(375, 548);
  for (const seatCount of [2, 4]) {
    const chairs: Chair[] = Array.from({ length: seatCount }, (_, seat) => ({
      kind: "other",
      avatar: { kind: "preset", id: autoAvatar(String(seat)) },
      connected: true,
      name: `ゲスト000${seat}`,
      host: seat === 0,
    }));
    const screen = await render(ResultSheet, {
      closed: false,
      keyboard: false,
      outcome: { detail: null, placements: chairs.map((_, seat) => ({ seat, rank: seat + 1 })) },
      reason: "対局が終わりました",
      draw: false,
      notes: new Map([[1, "時間切れ"]]),
      stats: new Map(chairs.map((_, seat) => [seat, seat === 0 ? "64 石" : "2 石"])),
      chairs,
      badge: createRawSnippet(() => ({ render: () => '<span aria-hidden="true"></span>' })),
      ownSeat: 0,
      close: vi.fn<() => void>(),
    });
    const dialog = screen.getByRole("dialog", { name: "対局終了" });
    await expect.element(dialog).toBeVisible();
    const table = dialog.element().querySelector("ol");
    const stats = Array.from(table?.querySelectorAll(".stat") ?? []);
    const results = Array.from(table?.querySelectorAll(".result") ?? []);
    expect(table?.querySelectorAll(".presence")).toHaveLength(0);
    const avatars = table?.querySelectorAll(".avatar") ?? [];
    expect(avatars).toHaveLength(seatCount);
    for (const avatar of avatars) {
      const face = avatar.getBoundingClientRect();
      const badge = avatar.querySelector(".badge")!.getBoundingClientRect();
      expect(Math.abs(badge.x + badge.width / 2 - (face.x + face.width / 2))).toBeLessThan(1);
      expect(badge.bottom).toBeLessThanOrEqual(
        avatar.closest("li")!.getBoundingClientRect().bottom,
      );
      expect(badge.bottom).toBeGreaterThan(face.bottom);
    }
    expect(stats).toHaveLength(seatCount);
    expect(results).toHaveLength(seatCount);
    expect(new Set(stats.map((cell) => cell.getBoundingClientRect().right)).size).toBe(1);
    expect(new Set(results.map((cell) => cell.getBoundingClientRect().left)).size).toBe(1);
    // 注記の列の分だけ名前の列は狭くなるが、今の名前（ゲスト＋4 桁）は FitText で縮めない。
    const names = Array.from(table?.querySelectorAll<HTMLElement>(".player-name .label") ?? []);
    expect(names.map((name) => name.style.fontSize)).toEqual(chairs.map(() => ""));
    await screen.unmount();
  }
});

test("375px の結果シートで 4 つのバッジの文を項目の途中で折り返さず、札からはみ出さない", async () => {
  await page.viewport(375, 548);
  const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
    Response.json({
      gameId: "four-shogi",
      badges: [
        { kind: "games", tier: 3, count: 100 },
        { kind: "wins", tier: 3, count: 50 },
        { kind: "knockouts", tier: 3, count: 51 },
        { kind: "perfect", tier: 3, count: 3 },
      ],
    }),
  );
  try {
    const screen = await render(RoomFrame, {
      roomId: "abc",
      view,
      snapshot: {
        ...snapshot,
        gameId: "four-shogi",
        status: "finished",
        yourSeat: 0,
        outcome: {
          detail: null,
          placements: [
            { seat: 0, rank: 1 },
            { seat: 1, rank: 2 },
          ],
        },
      },
      matchSaved: true,
      ready: true,
      serverTime: 0,
      error: "",
      home: vi.fn<() => void>(),
      join: vi.fn<(seat: number) => void>(),
      send: vi.fn<(command: RoomCommand) => void>(),
    });
    const button = screen.getByRole("button", { name: /バッジを 4 つ獲得/ });
    await expect.element(button).toBeVisible();
    const element = button.element();
    const box = element.getBoundingClientRect();
    expect(box.left).toBeGreaterThanOrEqual(0);
    expect(box.right).toBeLessThanOrEqual(375);
    const items = [...element.querySelectorAll(".summary > span")];
    expect(items.map((item) => item.textContent?.trim())).toEqual([
      "対局数 ★3 ·",
      "優勝数 ★3 ·",
      "撃破数 ★3 ·",
      "完全優勝 ★3",
    ]);
    for (const item of items) {
      expect(item.getClientRects()).toHaveLength(1);
      expect(item.getBoundingClientRect().right).toBeLessThanOrEqual(box.right);
      expect(Number.parseFloat(getComputedStyle(item).fontSize)).toBe(13);
    }
  } finally {
    fetch.mockRestore();
  }
});

function replayPlayer(name: string): Chair {
  return {
    kind: "other",
    avatar: { kind: "preset", id: autoAvatar(name) },
    connected: true,
    name,
    host: false,
  };
}

test("レート戦の棋譜は結果シートにレートを出し、375×548 で四人分の行が収まる", async () => {
  await page.viewport(375, 548);
  const chairs: Chair[] = [
    replayPlayer("WWWWWWWWWWWWWWWWW"),
    replayPlayer("ながいなまえのぷれいやーながいなまえのぷれいやーながいなまえのぷれいやー"),
    { kind: "cpu", level: { rated: "four-shogi-rated-5-v1" }, name: "カコイ" },
    replayPlayer("ゲスト0004"),
  ];
  const screen = await render(ResultSheet, {
    keyboard: false,
    outcome: {
      detail: null,
      placements: chairs.map((_, seat) => ({ seat, rank: seat + 1 })),
    },
    reason: "最後まで残ったプレイヤーの勝ちです。",
    draw: false,
    notes: new Map([
      [1, "投了"],
      [2, "詰み"],
      [3, "詰み"],
    ]),
    chairs,
    ownSeat: 1,
    close: vi.fn<() => void>(),
    replayRated: {
      excluded: false,
      seats: [
        { kind: "change", games: 3, before: 1500, after: 1521 },
        { kind: "change", games: 6, before: 1612, after: 1598 },
        { kind: "cpu", rating: 1512 },
        { kind: "change", games: 8, before: 1400, after: 1415 },
      ],
    },
  });
  const dialog = screen.getByRole("dialog", { name: "対局終了" });
  await expect.element(dialog.getByRole("heading", { name: /レート戦/ })).toBeVisible();
  await expect.element(dialog.getByText("認定中 3/5局")).toBeVisible();
  await expect.element(dialog.getByText("1612 →")).toBeVisible();
  await expect.element(dialog.getByText("1598")).toBeVisible();
  await expect.element(dialog.getByText("−14")).toBeVisible();
  await expect.element(dialog.getByText("1512")).toBeVisible();
  await expect.poll(() => dialog.element().getBoundingClientRect().bottom).toBe(548);
  const rows = dialog.getByRole("listitem").elements();
  expect(rows).toHaveLength(4);
  for (const row of rows) {
    const box = row.getBoundingClientRect();
    expect(box.top).toBeGreaterThanOrEqual(0);
    expect(box.bottom).toBeLessThanOrEqual(548);
    expect(box.left).toBeGreaterThanOrEqual(0);
    expect(box.right).toBeLessThanOrEqual(375);
  }
  await expect.element(dialog.getByText("+15")).toHaveClass("up");

  await screen.rerender({ replayRated: { excluded: true, seats: [null, null, null, null] } });
  await expect.element(dialog.getByText("この対局はレートに入りませんでした")).toBeVisible();
  await expect.element(dialog.getByText("1598")).not.toBeInTheDocument();
});
