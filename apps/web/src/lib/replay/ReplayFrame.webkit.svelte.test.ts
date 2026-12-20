import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import RoomFrame from "#lib/room/RoomFrame.svelte";
import ReplayFrame from "./ReplayFrame.svelte";
import { replayLayout } from "./test-fixtures";
// oxlint-disable-next-line import/no-unassigned-import -- 実際のレイアウトと同じトークンを使う。
import "@tetraboard/ui/tokens.css";

test.each([2, 4])("375×548 で %i 席の盤の大きさを保ち、再生の帯が収まる", async (seatCount) => {
  await page.viewport(375, 548);
  const { view, snapshot } = replayLayout(seatCount);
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
    moves: [{ mark: "", text: "開始", move: false }],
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
  await replay.getByRole("button", { name: "手の一覧（130 / 130 手）" }).click();
  await expect.element(replay.getByRole("region", { name: "手の一覧" })).toBeVisible();
  expect(rect(".move-popup").right).toBeLessThanOrEqual(375);
  expect(rect(".move-popup").top).toBeGreaterThanOrEqual(0);
  expect(rect(".move-popup").bottom).toBeLessThan(rect(".status").top);
  expect(document.documentElement.scrollHeight).toBe(548);
});
