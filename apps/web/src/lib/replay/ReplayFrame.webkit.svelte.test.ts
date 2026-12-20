import { createRawSnippet } from "svelte";
import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import type { RoomSnapshot } from "@tetraboard/realtime-api";
import type { GameView } from "#lib/room/game-view.ts";
import RoomFrame from "#lib/room/RoomFrame.svelte";
import ReplayFrame from "./ReplayFrame.svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 実際のレイアウトと同じトークンを使う。
import "@tetraboard/ui/tokens.css";

const content = createRawSnippet(() => ({ render: () => "<div></div>" }));

test.each([2, 4])("375×548 で %i 席の盤の大きさを保ち、再生の帯が収まる", async (seatCount) => {
  await page.viewport(375, 548);
  const view: GameView = {
    seatCount,
    header: { title: "対局", subtitle: "", chips: [] },
    waiting: { subtitle: "", note: "", ready: "", startingTime: 0 },
    seats: { order: [], notes: [] },
    board:
      seatCount === 4
        ? { render: content, panel: content, layoutClass: "shogi-layout" }
        : { render: content },
    play: { allowResign: false },
    cpuOptions: [],
    result: { reason: () => "", draw: false, notes: new Map() },
  };
  const snapshot: RoomSnapshot = {
    name: "",
    gameId: seatCount === 4 ? "four-shogi" : "reversi",
    settings: null,
    status: "playing",
    seatCount,
    hostId: "",
    yourSeat: null,
    seats: Array.from({ length: seatCount }, (_, seat) => ({
      kind: "human",
      playerId: String(seat),
    })),
    leftSeats: [],
    disconnectedSeats: [],
    pendingSeats: [0],
    game: null,
    version: "0",
    outcome: null,
  };
  const room = await render(RoomFrame, {
    roomId: "0123456789",
    view,
    snapshot,
    ready: true,
    serverTime: 0,
    error: "",
    home: () => {},
    join: () => {},
    send: () => {},
  });
  const roomBoard = room.container.querySelector(".board")!.getBoundingClientRect();
  await room.unmount();

  const replay = await render(ReplayFrame, {
    publicId: "0123456789",
    endedAt: 0,
    view,
    position: {
      serverTime: 0,
      snapshot: { ...snapshot, status: "finished", outcome: { placements: [], detail: null } },
    },
    step: 130,
    last: 130,
    go: () => {},
  });
  await expect.element(replay.getByRole("button", { name: "結果" })).toBeVisible();
  const rect = (selector: string) =>
    replay.container.querySelector(selector)!.getBoundingClientRect();
  expect(rect(".board").width).toBe(roomBoard.width);
  expect(rect(".board").height).toBe(roomBoard.height);
  expect(roomBoard.width).toBeGreaterThan(0);
  expect(rect(".status").height).toBe(52);
  expect(rect(".status").bottom).toBe(548);
  expect(rect(".status").right).toBeLessThanOrEqual(375);
  expect(rect(".status").top).toBeGreaterThanOrEqual(rect(".bottom-card").bottom);
  expect(document.documentElement.scrollHeight).toBe(548);
});
