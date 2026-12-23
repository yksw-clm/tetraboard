import { fourReversi, type FourReversiView } from "@tetraboard/four-reversi";
import type { RoomSnapshot } from "@tetraboard/realtime-api";
import { expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import RoomView from "#lib/room/RoomView.svelte";
import { squareName } from "../shared/square";
// oxlint-disable-next-line import/no-unassigned-import -- 実際のルームと同じトークンを使う。
import "@tetraboard/ui/tokens.css";

const transport = vi.hoisted(() => ({
  snapshot: undefined as ((value: RoomSnapshot, offset: number) => void) | undefined,
  ready: undefined as ((value: boolean) => void) | undefined,
  act: vi.fn<(action: unknown) => void>(),
}));
vi.mock("$app/navigation", () => ({ goto: vi.fn<() => void>() }));
vi.mock("#lib/room/connection.ts", () => ({
  connectRoom: (
    _id: string,
    events: {
      snapshot: typeof transport.snapshot;
      connected: typeof transport.ready;
    },
  ) => {
    transport.snapshot = events.snapshot;
    transport.ready = events.connected;
    return { act: transport.act, close: vi.fn<() => void>() };
  },
}));

const waiting: RoomSnapshot = {
  name: "ルーム",
  gameId: fourReversi.id,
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
  status: "waiting",
  yourSeat: 0,
  leftSeats: [],
  readySeats: [],
  startsAt: null,
  lastMatch: null,
  disconnectedSeats: [],
  pendingSeats: [],
  game: null,
  version: "waiting",
  outcome: null,
};
function start(mode: "singles" | "doubles") {
  return fourReversi.apply(fourReversi.initialState({ ...fourReversi.defaultSettings, mode }, 4), {
    type: "started",
    at: Date.now(),
    colors: ["white", "red", "black", "blue"],
  });
}
function playing(game: FourReversiView, yourSeat = game.turn): RoomSnapshot {
  return {
    ...waiting,
    status: "playing",
    yourSeat,
    game,
    version: "playing",
    pendingSeats: game.turn === null ? [] : [game.turn],
  };
}
function receive(snapshot: RoomSnapshot) {
  transport.snapshot?.(snapshot, 0);
  transport.ready?.(true);
}

test("待合せと対局中のヘッダーで作成時の設定を優先する", async () => {
  await page.viewport(1440, 900);
  const screen = await render(RoomView, { roomId: "abc" });
  const settings = { mode: "doubles", timeControl: { mainMs: 0, byoyomiMs: 30_000 } };
  const header = screen.getByRole("banner");
  receive({ ...waiting, settings });
  await expect.element(header.getByText("ダブルス", { exact: true })).toBeVisible();
  await expect.element(header.getByText("持ち時間なし＋30秒", { exact: true })).toBeVisible();
  await expect.element(screen.getByText("00:30", { exact: true }).first()).toBeVisible();

  const game = fourReversi.view(start("singles"), { kind: "spectator" });
  receive({ ...playing(game), settings });
  await expect.element(screen.getByText("手番", { exact: true })).toBeVisible();
  await expect.element(header.getByText("持ち時間なし＋30秒", { exact: true })).toBeVisible();
  await expect.element(header.getByText("ダブルス", { exact: true })).toBeVisible();
});

test("待合せに初期配置を出し、自分の手番でだけ候補を描いて着手を送る", async () => {
  transport.act.mockClear();
  const screen = await render(RoomView, { roomId: "abc" });
  receive(waiting);
  await expect.element(screen.getByRole("heading", { name: "ルーム 4/4人" })).toBeVisible();
  expect(screen.container.querySelectorAll(".stone-disc")).toHaveLength(8);
  expect(
    screen.container.querySelectorAll(
      "[data-room-board] button:not([aria-disabled]), [data-room-panel], .dot",
    ),
  ).toHaveLength(0);

  const game = fourReversi.view(start("singles"), { kind: "seat", seat: 2 });
  receive(playing(game, 0));
  await expect.element(screen.getByText("手番", { exact: true })).toBeVisible();
  expect(
    screen.container.querySelector(".bottom-card .stone-badge")?.getAttribute("aria-label"),
  ).toBe("白 2 石");
  await expect
    .element(screen.getByRole("button", { name: "D3 黒", exact: true }))
    .toHaveAttribute("aria-disabled", "true");
  await expect.element(screen.getByRole("button", { name: /置ける$/ })).not.toBeInTheDocument();
  expect(
    screen.container.querySelectorAll("[data-room-board] button:not([aria-disabled]), .dot"),
  ).toHaveLength(0);

  receive(playing(game));
  await expect
    .element(screen.getByRole("status"))
    .toHaveTextContent(`自分の番です。置ける場所は ${game.legalMoves.length} か所です`);
  expect(screen.container.querySelectorAll(".dot")).toHaveLength(game.legalMoves.length);
  await screen.getByRole("button", { name: "D3 黒", exact: true }).click();
  expect(transport.act).not.toHaveBeenCalled();
  const square = game.legalMoves[0]!;
  const coord = squareName(square);
  await screen.getByRole("button", { name: `${coord} 置ける` }).click();
  expect(transport.act).toHaveBeenCalledExactlyOnceWith({ type: "place", ...square });

  transport.ready?.(false);
  await expect.element(screen.getByRole("status")).toHaveTextContent("つなぎ直しています…");
  expect(
    screen.container.querySelectorAll("[data-room-board] button:not([aria-disabled]), .dot"),
  ).toHaveLength(0);
});

test("パスと脱落を札に出し、脱落しても石の見た目と数を維持する", async () => {
  const screen = await render(RoomView, { roomId: "abc" });
  const started = start("singles");
  const game = fourReversi.view(started, { kind: "spectator" });
  receive(playing({ ...game, passed: [3, 0], eliminated: [{ seat: 0, reason: "timeout" }] }, 0));
  await expect
    .element(screen.getByRole("status"))
    .toHaveTextContent("時間切れになりました。ほかの人の対局は続いています");
  expect(screen.container.querySelector(".bottom-card")?.textContent).toContain("時間切れ");
  expect(screen.container.querySelector(".top-card")?.textContent).toContain("パス");
  expect(screen.container.querySelector(".bottom-card")?.textContent).not.toContain("パス");
  await expect.element(screen.getByRole("img", { name: "白 2 石" })).toBeVisible();
  const whiteStones = [
    ...screen.container.querySelectorAll<SVGCircleElement>(".stone-disc"),
  ].filter((stone) => stone.style.fill.includes("white"));
  expect(whiteStones).toHaveLength(2);
  expect(whiteStones.map((stone) => getComputedStyle(stone).opacity)).toEqual(["1", "1"]);
  await expect.element(screen.getByRole("button", { name: "投了" })).not.toBeInTheDocument();
});

test("直前の手の点を四人リバーシの色で描く", async () => {
  const screen = await render(RoomView, { roomId: "abc" });
  const game = fourReversi.view(start("singles"), { kind: "spectator" });
  receive(playing({ ...game, lastMove: { x: 3, y: 3 } }, 0));
  await expect.element(screen.getByRole("group", { name: "盤" })).toBeInTheDocument();
  const last = screen.container.querySelector<SVGCircleElement>("[data-room-board] .last")!;
  expect(getComputedStyle(last).fill).toBe("rgb(139, 224, 78)");
});

test("チームが脱落した結果にチームと投了を表示し、石数を省く", async () => {
  const screen = await render(RoomView, { roomId: "abc" });
  const now = Date.now();
  let state = start("doubles");
  for (const event of fourReversi.forfeit(state, 2, "resigned", { now, random: () => 0.5 })) {
    state = fourReversi.apply(state, event);
  }
  receive({
    ...playing(fourReversi.view(state, { kind: "spectator" }), 2),
    status: "finished",
    outcome: fourReversi.outcome(state),
  });
  const dialog = screen.getByRole("dialog");
  await expect.element(dialog.getByText("投了しました。白・青チームの勝ちです。")).toBeVisible();
  await expect.element(dialog.getByText("白・青 チーム")).toBeVisible();
  await expect.element(dialog.getByText(/^\d+ 石$/)).not.toBeInTheDocument();
  await expect.element(dialog.getByRole("img", { name: "黒", exact: true })).toBeVisible();
  await expect.element(dialog.getByRole("img", { name: "黒 2 石" })).not.toBeInTheDocument();
  await expect.element(dialog.getByText("投了", { exact: true })).toBeVisible();
});

test("同点のダブルスは結果の見出しと両チームに引き分けを表示する", async () => {
  const screen = await render(RoomView, { roomId: "abc" });
  const state = { ...start("doubles"), turn: null, end: { reason: "all_passed" as const } };
  receive({
    ...playing(fourReversi.view(state, { kind: "spectator" }), 2),
    status: "finished",
    outcome: fourReversi.outcome(state),
  });
  const dialog = screen.getByRole("dialog");
  await expect
    .element(dialog.getByText("全員が置けなくなりました。チームの石の合計で勝ち負けが決まります。"))
    .toBeVisible();
  expect(
    [...screen.container.querySelectorAll("dialog .rank, dialog .team > span")].map((node) =>
      node.textContent?.trim(),
    ),
  ).toEqual(["引き分け", "引き分け", "引き分け"]);
});
