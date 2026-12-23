import { reversi, type ReversiState } from "@tetraboard/reversi";
import { invalidateAll } from "$app/navigation";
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
  notFound: undefined as (() => void) | undefined,
  closed: undefined as (() => void) | undefined,
  act: vi.fn<(action: unknown) => void>(),
  send: vi.fn<(command: unknown) => void>(),
}));
vi.mock("$app/navigation", () => ({
  goto: vi.fn<() => void>(),
  invalidateAll: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
}));
vi.mock("#lib/room/connection.ts", () => ({
  connectRoom: (
    _id: string,
    events: {
      snapshot: typeof transport.snapshot;
      connected: typeof transport.ready;
      notFound: typeof transport.notFound;
      closed: typeof transport.closed;
    },
  ) => {
    transport.snapshot = events.snapshot;
    transport.ready = events.connected;
    transport.notFound = events.notFound;
    transport.closed = events.closed;
    return { act: transport.act, send: transport.send, close: vi.fn<() => void>() };
  },
}));

const waiting: RoomSnapshot = {
  name: "ルーム",
  gameId: reversi.id,
  settings: null,
  hostId: "player0000",
  rated: null,
  tournament: null,
  seatCount: 2,
  seats: [
    { kind: "human", playerId: "player0000" },
    { kind: "human", playerId: "player0001" },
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

test.each([
  ["notFound", "ルームが見つかりません"],
  ["closed", "このルームは閉じました。"],
] as const)("%s で読み込み直し、ページが残る場合は元の案内を表示する", async (event, message) => {
  vi.mocked(invalidateAll).mockClear();
  const screen = await render(RoomView, { roomId: "abc" });
  transport[event]?.();
  expect(invalidateAll).toHaveBeenCalledOnce();
  const notice = event === "closed" ? screen.getByRole("status") : screen.getByRole("heading");
  await expect.element(notice).toHaveTextContent(message);
});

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
  expect(
    screen.container
      .querySelector<HTMLElement>(".room")
      ?.style.getPropertyValue("--last-move-mark"),
  ).toBe("var(--c-reversi-last)");

  receive(waiting);
  await expect.element(screen.getByText("ルーム abc・5分＋30秒")).toBeVisible();
  await expect
    .element(screen.getByRole("status"))
    .toHaveTextContent("全員が準備完了になると、石の色を決めて対局が始まります");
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

test("準備完了を切り替え、札と待合せに印を出す", async () => {
  transport.send.mockClear();
  const screen = await render(RoomView, { roomId: "abc" });
  receive(waiting);
  const lobby = screen.getByRole("region", { name: "対局前の席" });
  await expect.element(lobby.getByRole("img", { name: "準備中" })).toHaveLength(2);
  await screen.getByRole("button", { name: "準備完了", exact: true }).click();
  expect(transport.send).toHaveBeenLastCalledWith({ type: "ready", ready: true });
  receive({ ...waiting, readySeats: [0] });
  await expect.element(lobby.getByRole("img", { name: "準備中" })).toHaveLength(1);
  await expect.element(screen.getByRole("img", { name: "準備完了" })).toHaveLength(2);
  await screen.getByRole("button", { name: "準備を取り消す" }).click();
  expect(transport.send).toHaveBeenLastCalledWith({ type: "ready", ready: false });
  await lobby.getByRole("button", { name: "外す" }).click();
  expect(transport.send).toHaveBeenLastCalledWith({ type: "removePlayer", seat: 1 });
  receive({ ...waiting, yourSeat: 1 });
  await expect.element(lobby.getByRole("button", { name: "外す" })).not.toBeInTheDocument();
  transport.ready?.(false);
  await expect
    .element(screen.getByRole("button", { name: "準備完了", exact: true }))
    .toBeDisabled();
  receive({ ...waiting, yourSeat: null });
  await expect
    .element(screen.getByRole("button", { name: "準備完了", exact: true }))
    .not.toBeInTheDocument();
});

test("待機に戻っても、結果を閉じるまでは終局の盤を表示する", async () => {
  const screen = await render(RoomView, { roomId: "abc" });
  const finished = reversi.apply(start(), {
    type: "forfeited",
    at: Date.now(),
    seat: 1,
    reason: "resigned",
  });
  receive({ ...playing(finished, 1), status: "finished", outcome: reversi.outcome(finished) });
  const result = screen.getByRole("dialog", { name: "対局終了" });
  await expect.element(result).toBeVisible();
  receive(waiting);
  await expect.element(result).toBeVisible();
  expect(screen.container.querySelector(".board.waiting")).toBeNull();
  await result.getByRole("button", { name: "閉じる" }).click();
  await expect.element(screen.getByRole("region", { name: "対局前の席" })).toBeVisible();
  await expect.element(result).not.toBeInTheDocument();
});
