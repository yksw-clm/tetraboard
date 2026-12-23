import { SIZE, gomoku, type GomokuState } from "@tetraboard/gomoku";
import type { RoomSnapshot } from "@tetraboard/realtime-api";
import { createRawSnippet } from "svelte";
import { expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { createCurrentAppearance, useCurrentAppearance } from "#lib/appearance/current.svelte.ts";
import RoomView from "#lib/room/RoomView.svelte";
import type { GameView } from "#lib/room/game-view.ts";
import GomokuRoom from "./GomokuRoom.svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 実際のルームと同じトークンを使う。
import "@tetraboard/ui/tokens.css";

vi.mock("#lib/appearance/current.svelte.ts", { spy: true });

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
  gameId: gomoku.id,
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
  return gomoku.apply(
    gomoku.initialState(
      {
        forbiddenRules: true,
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
function playing(state: GomokuState, yourSeat: number | null = state.turn): RoomSnapshot {
  return {
    ...waiting,
    status: "playing",
    yourSeat,
    game: gomoku.view(state, { kind: "spectator" }),
    version: "playing",
    pendingSeats: [...gomoku.pendingSeats(state)],
  };
}
function receive(snapshot: RoomSnapshot) {
  transport.snapshot?.(snapshot, 0);
  transport.ready?.(true);
}

function doubleThree(): GomokuState {
  const state = start();
  const board = [...state.board];
  for (const [x, y] of [
    [4, 5],
    [6, 5],
    [5, 4],
    [5, 6],
  ] as const) {
    board[y * SIZE + x] = state.black;
  }
  board[7 * SIZE + 7] = state.black;
  return { ...state, board, lastMove: { x: 7, y: 7 } };
}

test("待合せは空の盤、石の色と禁手の案内、選んだ時間を見せる", async () => {
  await page.viewport(375, 548);
  const screen = await render(RoomView, { roomId: "abc" });
  receive({
    ...waiting,
    settings: { forbiddenRules: true, timeControl: { mainMs: 180_000, byoyomiMs: 30_000 } },
    seats: [waiting.seats[0]!, null],
  });
  await expect.element(screen.getByRole("heading", { name: "ルーム 1/2人" })).toBeVisible();
  await expect
    .element(
      screen.getByText(
        "石の色（黒・白）は始めるときに抽選で決まります。黒には禁手（三三・四四・長連）があります。",
      ),
    )
    .toBeVisible();
  await expect.element(screen.getByText("ルーム abc・3分＋30秒")).toBeVisible();
  await expect.element(screen.getByText("シングルス", { exact: true })).not.toBeInTheDocument();
  await expect.element(screen.getByRole("button", { name: "CPU を入れる" })).toBeVisible();
  expect(screen.container.querySelectorAll(".board.waiting .stone-disc")).toHaveLength(0);
  receive(waiting);
  await expect
    .element(screen.getByRole("status"))
    .toHaveTextContent("全員が準備完了になると、石の色を決めて対局が始まります");
});

test("黒の手番は禁手に印とラベルを出し、禁手以外の着手と投了を送る", async () => {
  await page.viewport(390, 664);
  transport.act.mockClear();
  transport.send.mockClear();
  const screen = await render(RoomView, { roomId: "abc" });
  const state = doubleThree();
  const status = screen.getByRole("status");
  receive(playing(start()));
  await expect.element(status).toHaveTextContent("自分の番です");
  expect(screen.container.querySelectorAll(".board .forbidden")).toHaveLength(0);
  receive({ ...playing(state), version: "with-forbidden" });
  const turn = "自分の番です。× の点は禁手で打てません";
  const blocked = screen.getByRole("button", { name: "F6 禁手（三三）" });
  await expect.element(status).toHaveTextContent(turn);
  expect(screen.container.querySelector(".board .forbidden")).not.toBeNull();
  expect(screen.container.querySelectorAll(".board .last")).toHaveLength(1);
  await screen.getByRole("button", { name: "H8 黒" }).click();
  await blocked.click();
  expect(transport.act).not.toHaveBeenCalled();
  await expect.element(status).toHaveTextContent("三三の禁手になるため、ここには打てません");

  receive({ ...playing(state), version: "next" });
  await expect.element(status).toHaveTextContent(turn);
  await blocked.click();
  await expect.element(status).toHaveTextContent("三三の禁手になるため、ここには打てません");
  transport.ready?.(false);
  await expect.element(blocked).toHaveAttribute("aria-disabled", "true");
  transport.ready?.(true);
  await expect.element(status).toHaveTextContent(turn);

  await screen.getByRole("button", { name: "A1", exact: true }).click();
  expect(transport.act).toHaveBeenCalledExactlyOnceWith({ type: "place", x: 0, y: 0 });
  await screen.getByRole("button", { name: "投了", exact: true }).click();
  await screen.getByRole("button", { name: "投了する" }).click();
  expect(transport.send).toHaveBeenCalledExactlyOnceWith({ type: "resign" });
});

test("相手の手番、観戦時、白の手番、禁手なしの局面には禁手の印を出さない", async () => {
  transport.act.mockClear();
  const screen = await render(RoomView, { roomId: "abc" });
  const state = doubleThree();
  const resign = screen.getByRole("button", { name: "投了", exact: true });
  for (const yourSeat of [0, null]) {
    receive(playing(state, yourSeat));
    await expect.element(resign).not.toBeInTheDocument();
    expect(screen.container.querySelectorAll(".board .forbidden")).toHaveLength(0);
    expect(
      screen.container.querySelector(".bottom-card .stone-badge")?.getAttribute("aria-label"),
    ).toBe(yourSeat === 0 ? "白" : "黒");
  }
  for (const position of [
    { ...state, turn: 0 },
    { ...state, forbiddenRules: false },
  ]) {
    receive(playing(position));
    await expect.element(screen.getByRole("status")).toHaveTextContent("自分の番です");
    const legal = screen.getByRole("button", { name: "F6", exact: true });
    await expect.element(legal).toBeVisible();
    expect(screen.container.querySelectorAll(".board .forbidden")).toHaveLength(0);
    await legal.click();
  }
  expect(transport.act.mock.calls).toEqual([
    [{ type: "place", x: 5, y: 5 }],
    [{ type: "place", x: 5, y: 5 }],
  ]);
});

test("結果の五連の石に輪を描き、勝者の行に五連を表示する", async () => {
  const screen = await render(RoomView, { roomId: "abc" });
  let state = start();
  for (let x = 3; x <= 7; x++) {
    state = gomoku.apply(state, { type: "placed", at: Date.now(), seat: 1, x, y: 7 });
    if (x < 7) state = gomoku.apply(state, { type: "placed", at: Date.now(), seat: 0, x, y: 9 });
  }
  receive({ ...playing(state, 1), status: "finished", outcome: gomoku.outcome(state) });
  const dialog = screen.getByRole("dialog", { name: "対局終了" });
  await expect.element(dialog.getByText("5 つ並べて勝ちました。")).toBeVisible();
  await expect.element(dialog.getByText("五連", { exact: true })).toBeVisible();
  await expect.element(dialog.getByText(/石$/)).not.toBeInTheDocument();
  expect(screen.container.querySelectorAll(".board .highlight")).toHaveLength(5);
});

test("夜藍ではゲームの色の後に組の最後の手の輪の色を渡す", async () => {
  const current = createCurrentAppearance({
    appearance: { shogi: "standard", reversi: "standard", gomoku: "indigo" },
    premium: true,
    canSave: true,
  });
  const useAppearance = vi.mocked(useCurrentAppearance);
  useAppearance.mockReturnValue(() => current);
  try {
    let look: string | undefined;
    await render(GomokuRoom, {
      snapshot: playing(doubleThree()),
      ready: true,
      serverTime: Date.now(),
      selectionEpoch: 0,
      act: () => {},
      children: createRawSnippet<[GameView]>((view) => ({
        render: () => "<div></div>",
        setup: () => {
          look = view().look;
        },
      })),
    });
    expect(look).toMatch(/^--last-move-mark:var\(--c-gomoku-last\);.*--last-move-mark:#c4b5fd;/);
  } finally {
    useAppearance.mockRestore();
  }
});
