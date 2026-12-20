import type { RoomSnapshot } from "@tetraboard/realtime-api";
import { expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 画面と同じトークンで確認する。
import "@tetraboard/ui/tokens.css";
import RoomFrame from "./RoomFrame.svelte";
import type { RoomCommand } from "./connection";
import type { GameView } from "./game-view";

const view: GameView = {
  seatCount: 2,
  header: { title: "対局", subtitle: "", chips: [] },
  waiting: { subtitle: "", note: "", ready: "", startingTime: 0 },
  seats: { order: [0, 1], notes: [] },
  board: {},
  play: { allowResign: false },
  cpuOptions: [],
  result: { reason: () => "対局が終わりました", draw: false, notes: new Map() },
};
const snapshot: RoomSnapshot = {
  name: "ルーム",
  gameId: "test",
  settings: null,
  hostId: "host",
  seatCount: 2,
  seats: [null, null],
  status: "playing",
  yourSeat: null,
  pendingSeats: [],
  game: null,
  version: "v",
  outcome: null,
};

test("結果シートは自動表示とクリックでは枠を出さず、Enter では盤を見るボタンに焦点を置く", async () => {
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
  const close = dialog.getByRole("button", { name: "盤を見る" });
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
  await close.click();
  await expect.element(dialog).not.toBeInTheDocument();

  await trigger.click();
  await expectContentFocus();
  await close.click();
  await expect.element(dialog).not.toBeInTheDocument();

  (trigger.element() as HTMLElement).focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(close).toHaveFocus();
});
