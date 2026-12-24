import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { autoAvatar } from "#lib/profile/avatars.ts";
import RoomFrame from "#lib/room/RoomFrame.svelte";
import ReplayFrame from "./ReplayFrame.svelte";
import { replayLayout } from "./test-fixtures";
// oxlint-disable-next-line import/no-unassigned-import -- 実際のレイアウトと同じトークンを使う。
import "@tetraboard/ui/tokens.css";

test.each([2, 4])(
  "375×548 で %i 席の盤の大きさを保ち、再生の帯が収まる（対局した人）",
  async (seatCount) => {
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
        snapshot: {
          ...snapshot,
          yourSeat: 0,
          status: "finished",
          outcome: { placements: [], detail: null },
        },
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
  },
);

test.each([2, 4])(
  "375×548 で %i 席の棋譜を対局していない人が開くと、遊ぶ入口が札・盤・帯に重ならない",
  async (seatCount) => {
    await page.viewport(375, 548);
    const { view, snapshot } = replayLayout(seatCount);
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
    const name = seatCount === 4 ? "四人将棋" : "リバーシ";
    const band = replay.getByRole("region", { name: "このゲームを遊ぶ" });
    await expect.element(band.getByRole("link", { name: `${name}を遊ぶ` })).toBeVisible();
    await expect.element(band.getByText("登録なしですぐ遊べます。", { exact: true })).toBeVisible();
    const rect = (selector: string) =>
      replay.container.querySelector(selector)!.getBoundingClientRect();
    const bar = band.element().getBoundingClientRect();
    expect(bar.top).toBe(48);
    expect(bar.height).toBe(44);
    for (const selector of [".top-card", ".board", ".bottom-card", ".status"]) {
      expect(rect(selector).top).toBeGreaterThanOrEqual(bar.bottom);
    }
    expect(rect(".bottom-card").bottom).toBeLessThanOrEqual(rect(".status").top);
    expect(rect(".status").bottom).toBe(548);
    expect(rect(".board").width).toBeGreaterThan(0);
    expect(document.documentElement.scrollHeight).toBe(548);
  },
);

test("旧版の再生と結果では時計や CPU の強さを出さず、記録だけの席にメニューを出さない", async () => {
  await page.viewport(390, 664);
  const { view, snapshot } = replayLayout(4);
  view.seats.clock = {
    remainingMs: [300000, 300000, 300000, 300000],
    running: null,
    timeControl: { byoyomiMs: 30000 },
  };
  view.cpuOptions = [{ level: 3, label: "Lv3" }];
  const screen = await render(ReplayFrame, {
    publicId: "0123456789",
    endedAt: 0,
    view,
    showClock: false,
    rated: { seats: null, excluded: false },
    profiles: new Map([
      [
        "0",
        {
          name: "夕凪",
          avatar: { kind: "preset" as const, id: autoAvatar("0") },
          handle: null,
          deleted: false,
          recordOnly: true as const,
        },
      ],
    ]),
    position: {
      serverTime: 0,
      snapshot: {
        ...snapshot,
        seats: [
          snapshot.seats[0]!,
          snapshot.seats[1]!,
          { kind: "cpu", level: { legacy: "3" } },
          { kind: "cpu", level: { legacy: "3" } },
        ],
        status: "finished",
        outcome: {
          detail: null,
          placements: [
            { seat: 0, rank: 1 },
            { seat: 1, rank: 2 },
            { seat: 2, rank: 3 },
            { seat: 3, rank: 4 },
          ],
        },
      },
    },
    step: 1,
    last: 1,
    go: () => {},
  });
  const mark = screen.getByRole("banner").element().querySelector<HTMLElement>(".mobile-marks")!;
  expect(mark.textContent).toContain("レート戦");
  await expect.element(mark).toBeVisible();
  expect(screen.getByText("CPU", { exact: true }).elements()).toHaveLength(2);
  await expect.element(screen.getByText("05:00")).not.toBeInTheDocument();
  await expect.element(screen.getByText("Lv3")).not.toBeInTheDocument();
  await expect.element(screen.getByRole("button", { name: "夕凪" })).not.toBeInTheDocument();

  await screen.getByRole("button", { name: "結果" }).click();
  const result = screen.getByRole("dialog");
  await expect.element(result.getByRole("heading", { name: /レート戦/ })).toBeVisible();
  expect(result.getByText("CPU", { exact: true }).elements()).toHaveLength(2);
  await expect.element(result.getByText("Lv3")).not.toBeInTheDocument();
  await expect.element(result.getByRole("button", { name: "夕凪" })).not.toBeInTheDocument();
});

test.each([
  [1280, 800],
  [1024, 768],
  [390, 664],
  [375, 548],
])(
  "%i×%i で長い終局の文を手の一覧の幅で折り返し、短い手の行の高さは変えない",
  async (width, height) => {
    await page.viewport(width, height);
    const { view, snapshot } = replayLayout(4);
    const moves = [
      { mark: "", text: "開始", move: false },
      { mark: "南", text: "5六歩", move: true },
      { mark: "西", text: "退室", move: false, note: "時間切れ" },
      { mark: "", text: "連続王手の千日手で、王手を続けた側の負けです。", move: false },
      { mark: "", text: "人間のプレイヤーがいなくなったため終局しました。", move: false },
    ];
    const screen = await render(ReplayFrame, {
      publicId: "0123456789",
      endedAt: 0,
      view,
      position: {
        serverTime: 0,
        snapshot: { ...snapshot, status: "finished", outcome: { placements: [], detail: null } },
      },
      moves,
      step: moves.length - 1,
      last: moves.length - 1,
      go: () => {},
    });
    if (width < 1024) {
      await screen.getByRole("button", { name: /^手の一覧/ }).click();
    }
    await expect
      .element(screen.getByRole("button", { name: /人間のプレイヤーがいなくなった/ }))
      .toBeVisible();
    const entries = [...screen.container.querySelectorAll<HTMLElement>(".entry")].filter(
      (entry) => entry.getClientRects().length,
    );
    expect(entries).toHaveLength(moves.length);
    const heights = entries.map((entry) => entry.getBoundingClientRect().height);
    for (const entry of entries) {
      const box = entry.getBoundingClientRect();
      expect(entry.scrollWidth).toBeLessThanOrEqual(entry.clientWidth);
      for (const part of entry.children) {
        expect(part.getBoundingClientRect().right).toBeLessThanOrEqual(box.right);
      }
    }
    expect(heights[1]).toBe(heights[0]);
    expect(heights[2]).toBe(heights[0]);
    expect(heights[4]).toBeGreaterThanOrEqual(heights[0]!);
  },
);

test("レート戦の CPU の名前を棋譜の席と結果に出す", async () => {
  await page.viewport(390, 664);
  const { view, snapshot } = replayLayout(4);
  view.result = {
    summary: { kind: "loss", cause: "resigned", loser: 0, winner: { seat: 1 }, fallback: "" },
    notes: new Map(),
    draw: false,
  };
  const screen = await render(ReplayFrame, {
    publicId: "0123456789",
    endedAt: 0,
    view,
    position: {
      serverTime: 0,
      snapshot: {
        ...snapshot,
        seats: [
          snapshot.seats[0]!,
          { kind: "cpu", level: { rated: "four-shogi-rated-3-v1" } },
          snapshot.seats[2]!,
          { kind: "cpu", level: { rated: "unknown" } },
        ],
        status: "finished",
        outcome: {
          detail: null,
          placements: [
            { seat: 0, rank: 1 },
            { seat: 1, rank: 2 },
          ],
        },
      },
    },
    step: 1,
    last: 1,
    go: () => {},
  });
  await expect.element(screen.getByText("ヨツメ 1", { exact: true })).toBeVisible();
  await expect.element(screen.getByText("CPU 2", { exact: true })).toBeVisible();
  await screen.getByRole("button", { name: "結果" }).click();
  const result = screen.getByRole("dialog");
  await expect.element(result.getByText("ヨツメ 1", { exact: true })).toBeVisible();
  await expect.element(result.getByText(/ヨツメ 1さんの勝ちです/)).toBeVisible();
});
