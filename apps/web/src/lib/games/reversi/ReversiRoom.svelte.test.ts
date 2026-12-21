import { reversi, type ReversiState } from "@tetraboard/reversi";
import type { RoomSnapshot } from "@tetraboard/realtime-api";
import { expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import RoomView from "#lib/room/RoomView.svelte";
import { setArrivalShare } from "#lib/room/arrival-share.ts";
import { setArrivalNotice } from "#lib/room/arrival-notice.ts";
// oxlint-disable-next-line import/no-unassigned-import -- 実際のルームと同じトークンを使う。
import "@tetraboard/ui/tokens.css";

const transport = vi.hoisted(() => ({
  snapshot: undefined as ((value: RoomSnapshot, offset: number) => void) | undefined,
  ready: undefined as ((value: boolean) => void) | undefined,
  act: vi.fn<(action: unknown) => void>(),
  send: vi.fn<(command: unknown) => void>(),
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
    return { act: transport.act, send: transport.send, close: vi.fn<() => void>() };
  },
}));

const waiting: RoomSnapshot = {
  name: "ルーム",
  gameId: reversi.id,
  settings: null,
  hostId: "player0000",
  seatCount: 2,
  seats: [
    { kind: "human", playerId: "player0000" },
    { kind: "human", playerId: "player0001" },
  ],
  status: "waiting",
  yourSeat: 0,
  leftSeats: [],
  disconnectedSeats: [],
  pendingSeats: [],
  game: null,
  version: "waiting",
  outcome: null,
};
function start() {
  return reversi.apply(
    reversi.initialState(
      {
        timeControl: { mainMs: 60_000, byoyomiMs: 30_000 },
      },
      2,
    ),
    {
      type: "started",
      at: Date.now(),
      black: 1,
    },
  );
}
function playing(state: ReversiState, yourSeat = state.turn): RoomSnapshot {
  return {
    ...waiting,
    status: "playing",
    yourSeat,
    game: reversi.view(state, { kind: "spectator" }),
    version: "playing",
    pendingSeats: [...reversi.pendingSeats(state)],
  };
}
function receive(snapshot: RoomSnapshot) {
  transport.snapshot?.(snapshot, 0);
  transport.ready?.(true);
}

test("参加できなかったお知らせは最初のスナップショットと接続の後も表示する", async () => {
  const notice = "満席になりました。観戦者として入りました。";
  setArrivalNotice("abc", notice);
  const screen = await render(RoomView, { roomId: "abc" });
  await expect.element(screen.getByText(notice)).toBeVisible();
  receive({ ...waiting, yourSeat: null });
  await expect.element(screen.getByRole("heading", { name: "ルーム 2/2人" })).toBeVisible();
  await expect.element(screen.getByText(notice)).toBeVisible();
});

test("到着の印は最初のスナップショットで共有のシートを開く一度だけ使う", async () => {
  const roomId = "abc";
  const snapshot = { ...waiting, seats: [waiting.seats[0]!, null] };
  setArrivalShare(roomId);
  const first = await render(RoomView, { roomId });
  await expect.element(first.getByRole("dialog")).not.toBeInTheDocument();
  receive(snapshot);
  await expect.element(first.getByRole("dialog", { name: "友達を呼ぶ" })).toBeVisible();
  await first.unmount();

  const second = await render(RoomView, { roomId });
  receive(snapshot);
  const lobby = second.getByRole("region", { name: "対局前の席" });
  await expect.element(lobby).toBeVisible();
  await expect.element(second.getByRole("dialog")).not.toBeInTheDocument();
  await lobby.getByRole("button", { name: "友達を呼ぶ" }).click();
  await expect.element(second.getByRole("dialog", { name: "友達を呼ぶ" })).toBeVisible();
});

test("待合せは初期配置と選んだ時間、CPU の案内を見せる", async () => {
  await page.viewport(375, 548);
  const screen = await render(RoomView, { roomId: "abc" });
  receive({
    ...waiting,
    settings: { timeControl: { mainMs: 180_000, byoyomiMs: 30_000 } },
    seats: [waiting.seats[0]!, null],
  });
  await expect.element(screen.getByRole("heading", { name: "ルーム 1/2人" })).toBeVisible();
  await expect
    .element(screen.getByText("石の色（黒・白）は始めるときに抽選で決まります。"))
    .toBeVisible();
  await expect.element(screen.getByText("ルーム abc・3分＋30秒")).toBeVisible();
  await expect.element(screen.getByText("シングルス", { exact: true })).not.toBeInTheDocument();
  await expect.element(screen.getByRole("button", { name: "CPU を入れる" })).toBeVisible();
  expect(screen.container.querySelectorAll(".board.waiting .stone-disc")).toHaveLength(4);

  receive(waiting);
  await expect.element(screen.getByText("ルーム abc・5分＋30秒")).toBeVisible();
  await expect
    .element(screen.getByRole("status"))
    .toHaveTextContent("ホストが始めると、石の色を決めて対局が始まります");
});

test("自分の手番にだけ置ける印と投了を表示する", async () => {
  await page.viewport(390, 664);
  transport.act.mockClear();
  transport.send.mockClear();
  const screen = await render(RoomView, { roomId: "abc" });
  const state = start();
  receive(playing(state, 0));
  const legal = screen.getByRole("button", { name: "D3 置ける" });
  const resign = screen.getByRole("button", { name: "投了", exact: true });
  await expect.element(legal).not.toBeInTheDocument();
  await expect.element(resign).not.toBeInTheDocument();
  await expect.element(screen.getByText("1分＋30秒", { exact: true })).toBeVisible();
  expect(screen.container.querySelectorAll(".board .dot")).toHaveLength(0);
  expect(
    screen.container.querySelector(".bottom-card .stone-badge")?.getAttribute("aria-label"),
  ).toBe("白 2 石");

  receive(playing(state));
  await expect
    .element(screen.getByRole("status"))
    .toHaveTextContent("自分の番です。置ける場所は 4 か所です");
  await expect
    .element(screen.getByRole("button", { name: "持将棋を提案" }))
    .not.toBeInTheDocument();
  await expect.element(screen.getByRole("button", { name: "入玉宣言" })).not.toBeInTheDocument();
  expect(screen.container.querySelectorAll(".board .dot")).toHaveLength(4);
  await screen.getByRole("button", { name: "D5 黒" }).click();
  expect(transport.act).not.toHaveBeenCalled();
  await legal.click();
  expect(transport.act).toHaveBeenCalledExactlyOnceWith({ type: "place", x: 3, y: 2 });
  await resign.click();
  await screen.getByRole("button", { name: "投了する" }).click();
  expect(transport.send).toHaveBeenCalledExactlyOnceWith({ type: "resign" });
});

test("自動パスで手番が戻ったらパスした相手の札に表示する", async () => {
  const screen = await render(RoomView, { roomId: "abc" });
  const state = start();
  receive(playing({ ...state, passes: 1 }));
  await expect.element(screen.getByText("パス", { exact: true })).toBeVisible();
  expect(screen.container.querySelector(".top-card")?.textContent).toContain("パス");
  expect(screen.container.querySelector(".bottom-card")?.textContent).not.toContain("パス");
  receive(playing(state));
  await expect.element(screen.getByText("パス", { exact: true })).not.toBeInTheDocument();
});

test("結果には勝者、投了、石の数と色を表示する", async () => {
  const screen = await render(RoomView, { roomId: "abc" });
  const finished = reversi.apply(start(), {
    type: "forfeited",
    at: Date.now(),
    seat: 1,
    reason: "resigned",
  });
  receive({ ...playing(finished, 1), status: "finished", outcome: reversi.outcome(finished) });
  const dialog = screen.getByRole("dialog", { name: "対局終了" });
  await expect.element(dialog.getByText(/さんの勝ちです。/)).toBeVisible();
  await expect.element(dialog.getByText("投了", { exact: true })).toBeVisible();
  await expect.element(dialog.getByText("2 石", { exact: true })).toHaveLength(2);
  expect(
    dialog
      .element()
      .querySelectorAll('.stone-badge[aria-label="黒"], .stone-badge[aria-label="白"]'),
  ).toHaveLength(2);
});
