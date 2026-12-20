import type { RoomSnapshot } from "@tetraboard/realtime-api";
import { createRawSnippet } from "svelte";
import { expect, test, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import type { RoomCommand } from "./connection";
import RoomFrame from "./RoomFrame.svelte";
import type { GameView } from "./game-view";

const view: GameView = {
  seatCount: 2,
  header: { title: "対局", subtitle: "", chips: [] },
  waiting: { subtitle: "", note: "", ready: "そろいました", startingTime: 0 },
  seats: {
    order: [1, 0],
    badge: createRawSnippet<[number]>((seat) => ({
      render: () => `<span data-test-badge>席 ${seat()}</span>`,
    })),
    notes: [{ kind: "info", label: "パス" }],
  },
  board: {},
  play: { allowResign: false },
  cpuOptions: [],
};

const snapshot: RoomSnapshot = {
  name: "ルーム",
  gameId: "test",
  settings: null,
  hostId: "player0000",
  seatCount: 2,
  seats: [
    { kind: "human", playerId: "player0000" },
    { kind: "human", playerId: "player0001" },
  ],
  status: "playing",
  yourSeat: 0,
  pendingSeats: [0],
  version: "v",
  outcome: null,
  game: null,
};
const props = {
  roomId: "abc",
  ready: true,
  serverTime: 0,
  error: "",
  home: vi.fn<() => void>(),
  join: vi.fn<(seat: number) => void>(),
  send: vi.fn<(command: RoomCommand) => void>(),
};

test("2 席を上下に並べて箱を省き、対局中だけ席の印を出す", async () => {
  const screen = await render(RoomFrame, {
    ...props,
    view,
    snapshot: { ...snapshot, status: "waiting", pendingSeats: [] },
  });
  const find = (selector: string) => screen.container.querySelector(selector);
  expect(find(".top-card")?.textContent).toContain("ゲスト0000");
  expect(find(".bottom-card")?.textContent).toContain("ゲスト0001");
  expect(find(".left-card, .right-card, [data-room-panel], [data-test-badge]")).toBeNull();
  await screen.rerender({ snapshot });
  expect(find(".top-card")?.textContent).toContain("席 0");
  expect(find(".bottom-card")?.textContent).toContain("席 1");
  expect(find(".top-card")?.textContent).toContain("パス");
  expect(find(".top-card")?.textContent).not.toContain("手番");
  await expect.element(screen.getByRole("status")).toHaveTextContent("あなたの番です");
});

test("結果をチーム順に分け、集計と各人の数を表示する", async () => {
  const screen = await render(RoomFrame, {
    ...props,
    view: {
      ...view,
      seats: {
        ...view.seats,
        resultBadge: createRawSnippet<[number]>((seat) => ({
          render: () => `<span>結果の印 ${seat()}</span>`,
        })),
      },
      result: {
        reason: () => "集計しました",
        draw: false,
        notes: new Map([[0, "時間切れ"]]),
        stats: new Map([
          [0, "8 石"],
          [1, "20 石"],
        ]),
        teams: new Map([
          [0, { label: "黒", stat: "8 石 合計" }],
          [1, { label: "白", stat: "20 石 合計" }],
        ]),
      },
    },
    snapshot: {
      ...snapshot,
      status: "finished",
      pendingSeats: [],
      outcome: {
        detail: null,
        placements: [
          { seat: 0, team: 0, rank: 2 },
          { seat: 1, team: 1, rank: 1 },
        ],
      },
    },
  });
  const dialog = screen.getByRole("dialog", { name: "対局終了" });
  await expect.element(dialog).toBeVisible();
  const lists = [...screen.container.querySelectorAll("dialog ol")];
  expect(lists).toHaveLength(2);
  expect(lists[0]?.firstElementChild?.textContent).toMatch(/白 チーム.*20 石 合計.*勝ち/s);
  expect(lists[0]?.lastElementChild?.textContent).toMatch(/結果の印 1.*ゲスト0001.*20 石/s);
  expect(lists[1]?.firstElementChild?.textContent).toMatch(/黒 チーム.*8 石 合計.*負け/s);
  expect(lists[1]?.lastElementChild?.textContent).toMatch(
    /結果の印 0.*ゲスト0000.*8 石.*時間切れ/s,
  );
  expect(lists[1]?.querySelectorAll("li.mine")).toHaveLength(2);
  expect(lists[1]?.querySelector("li > b")).toBeNull();
  await expect.element(dialog.getByText("負け", { exact: true }).first()).toBeVisible();
});
