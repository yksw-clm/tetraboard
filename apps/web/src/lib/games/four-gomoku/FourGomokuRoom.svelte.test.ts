import { fourGomoku, type FourGomokuView } from "@tetraboard/four-gomoku";
import type { RoomSnapshot } from "@tetraboard/realtime-api";
import { expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import RoomView from "#lib/room/RoomView.svelte";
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
  gameId: fourGomoku.id,
  settings: null,
  hostId: "player0000",
  rated: null,
  tournament: null,
  seatCount: 4,
  seats: [
    { kind: "human", playerId: "player0000" },
    { kind: "human", playerId: "player0001" },
    { kind: "human", playerId: "player0002" },
    { kind: "human", playerId: "player0003" },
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
  return fourGomoku.apply(fourGomoku.initialState({ ...fourGomoku.defaultSettings, mode }, 4), {
    type: "started",
    at: Date.now(),
    colors: ["white", "red", "black", "blue"],
  });
}
function playing(game: FourGomokuView, yourSeat = game.turn): RoomSnapshot {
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

test("待合せは空の盤を表示し、自分の手番にだけ着手できる", async () => {
  await page.viewport(390, 664);
  transport.act.mockClear();
  const screen = await render(RoomView, { roomId: "abc" });
  receive({ ...waiting, seats: [waiting.seats[0]!, null, null, null] });
  await expect.element(screen.getByRole("heading", { name: "ルーム 1/4人" })).toBeVisible();
  expect(screen.container.querySelectorAll("[data-room-board] .stone-disc")).toHaveLength(0);
  await expect.element(screen.getByRole("button", { name: "CPU を入れる" }).first()).toBeVisible();
  await expect
    .element(screen.getByRole("status").getByText("空き席に友達か CPU が入ると始められます"))
    .toBeVisible();

  const started = start("singles");
  const game = fourGomoku.apply(started, { type: "placed", at: Date.now(), seat: 2, x: 7, y: 7 });
  receive(playing(game, 2));
  const black = screen.getByRole("button", { name: "H8 黒", exact: true });
  await expect.element(black).toHaveAttribute("aria-disabled", "true");
  expect(
    screen.container.querySelector(".bottom-card .stone-badge")?.getAttribute("aria-label"),
  ).toBe("黒");
  expect(transport.act).not.toHaveBeenCalled();

  receive(playing(game));
  await expect
    .element(screen.getByRole("status").getByText("自分の番です", { exact: true }))
    .toBeVisible();
  await black.click();
  expect(transport.act).not.toHaveBeenCalled();
  await screen.getByRole("button", { name: "I8", exact: true }).click();
  expect(transport.act).toHaveBeenCalledExactlyOnceWith({ type: "place", x: 8, y: 7 });
});

test("五連で抜けた人の順位を札に、完成した連を盤に表示する", async () => {
  await page.viewport(1440, 900);
  const screen = await render(RoomView, { roomId: "abc" });
  let game = start("singles");
  for (let x = 0; x < 5; x++) {
    for (const [y, seat] of [2, 0, 1, 3].entries()) {
      game = fourGomoku.apply(game, { type: "placed", at: Date.now(), seat, x, y: y * 2 });
      if (x === 4) break;
    }
  }
  receive(playing(game, 2));
  await expect.element(screen.getByText("1位", { exact: true })).toBeVisible();
  expect(screen.container.querySelectorAll("[data-room-board] .highlight")).toHaveLength(5);
  // 最後の手の輪は四人五目並べの紫で、五連の黄色の輪の外に描く。
  const last = screen.container.querySelector<SVGCircleElement>("[data-room-board] .last")!;
  expect(getComputedStyle(last).stroke).toBe("rgb(109, 40, 217)");
  await expect.element(screen.getByRole("button", { name: "投了" })).not.toBeInTheDocument();
});

test("ダブルスの投了はチームの勝敗と投了した人の注記を表示する", async () => {
  const screen = await render(RoomView, { roomId: "abc" });
  const finished = fourGomoku.apply(start("doubles"), {
    type: "forfeited",
    at: Date.now(),
    seat: 2,
    reason: "resigned",
  });
  receive({ ...playing(finished, 2), status: "finished", outcome: fourGomoku.outcome(finished) });
  const dialog = screen.getByRole("dialog");
  await expect.element(dialog.getByText("投了しました。白・青チームの勝ちです。")).toBeVisible();
  await expect.element(dialog.getByText("白・青 チーム")).toBeVisible();
  await expect.element(dialog.getByText("黒・赤 チーム")).toBeVisible();
  await expect.element(dialog.getByText("投了", { exact: true })).toBeVisible();
  await expect.element(dialog.getByText(/^\d+ 石$/)).not.toBeInTheDocument();
});
