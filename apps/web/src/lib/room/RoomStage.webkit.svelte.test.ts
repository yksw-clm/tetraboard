import type { RoomSnapshot } from "@tetraboard/realtime-api";
import { expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { createRawSnippet } from "svelte";
import { render } from "vitest-browser-svelte";
import RoomView from "./RoomView.svelte";
import RoomFrame from "./RoomFrame.svelte";
import type { GameView } from "./game-view";
// oxlint-disable-next-line import/no-unassigned-import -- 実際のレイアウトと同じトークンを使う。
import "@tetraboard/ui/tokens.css";

vi.mock("#lib/push/support.ts", () => ({ pushSupport: () => "ok" }));

const transport = vi.hoisted(() => ({
  snapshot: undefined as ((snapshot: RoomSnapshot, offset: number) => void) | undefined,
  connected: undefined as ((ready: boolean) => void) | undefined,
}));
vi.mock("#lib/room/connection.ts", () => ({
  connectRoom: (_id: string, events: typeof transport) => {
    transport.snapshot = events.snapshot;
    transport.connected = events.connected;
    return { close: () => {} };
  },
}));

const view: GameView = {
  seatCount: 4,
  moves: null,
  header: { title: "対局", subtitle: "", chips: [] },
  waiting: { settings: [], subtitle: "", note: "", ready: "", startingTime: 0 },
  seats: { order: [], notes: [] },
  board: {},
  play: { allowResign: false },
  cpuOptions: [],
};
const props = {
  roomId: "abc",
  ready: false,
  serverTime: 0,
  error: "",
  home: () => {},
  join: () => {},
  send: () => {},
};

// calc() と round() の結果を描いた盤の大きさで確かめる（ADR 0019）。
test.each([
  [390, 664, 378],
  [1440, 900, 632],
  [1280, 800, 504],
])("%ix%i で箱のない 4 席の盤を %ipx にする", async (width, height, boardSize) => {
  await page.viewport(width, height);
  const screen = await render(RoomFrame, { ...props, view });
  expect(screen.container.querySelector(".board")?.getBoundingClientRect().width).toBe(boardSize);
});

test("375x548 で箱のない 4 席の盤を 352px にし、上下に 4px の余白を置く", async () => {
  await page.viewport(375, 548);
  const screen = await render(RoomFrame, { ...props, view });
  const rect = (selector: string) =>
    screen.container.querySelector(selector)!.getBoundingClientRect();
  expect(rect(".board").width).toBe(352);
  expect(rect(".top-card").top - rect("header").bottom).toBe(4);
  expect(rect(".status").top - rect(".bottom-card").bottom).toBe(4);
});

test.each([
  [375, 548, 352],
  [1024, 900, 632],
])("%ix%i で上下の札を盤の列に置く", async (width, height, boardSize) => {
  await page.viewport(width, height);
  const screen = await render(RoomFrame, { ...props, view: { ...view, seatCount: 2 } });
  const rect = (selector: string) =>
    screen.container.querySelector(selector)!.getBoundingClientRect();
  const board = rect(".board");
  expect(board.width).toBe(boardSize);
  const top = rect(".top-card");
  const bottom = rect(".bottom-card");
  expect(top.left).toBe(board.left);
  expect(top.bottom).toBeLessThan(board.top);
  expect(bottom.right).toBe(board.right);
  expect(bottom.top).toBeGreaterThan(board.bottom);
  const cardWidth = width < 1024 ? boardSize : 184;
  expect(top.width).toBe(cardWidth);
  expect(bottom.width).toBe(cardWidth);
});

test("390x664 で 2 席の札と盤を上下の帯の中央に置く", async () => {
  await page.viewport(390, 664);
  const screen = await render(RoomFrame, { ...props, view: { ...view, seatCount: 2 } });
  const rect = (selector: string) =>
    screen.container.querySelector(selector)!.getBoundingClientRect();
  expect(rect(".top-card").top - rect("header").bottom).toBeCloseTo(
    rect(".status").top - rect(".bottom-card").bottom,
    0,
  );
});

test.each([
  { height: 664, stand: "駒台なし", panel: undefined },
  { height: 844, stand: "駒台なし", panel: undefined },
  {
    height: 844,
    stand: "駒台あり",
    panel: createRawSnippet(() => ({ render: () => "<div></div>" })),
  },
])("390x$height で 4 席（$stand）の舞台を上下の帯の中央に置く", async ({ height, panel }) => {
  await page.viewport(390, height);
  const screen = await render(RoomFrame, {
    ...props,
    view: panel ? { ...view, board: { panel } } : view,
  });
  const rect = (selector: string) =>
    screen.container.querySelector(selector)!.getBoundingClientRect();
  const topGap = rect(".top-card").top - rect("header").bottom;
  expect(topGap).toBeCloseTo(rect(".status").top - rect(".bottom-card").bottom, 0);
  expect(topGap).toBeGreaterThan(0);
});

test("390x664 で駒台のない 4 席の舞台を中央に置き、待合せの板を盤に重ねる", async () => {
  await page.viewport(390, 664);
  const screen = await render(RoomFrame, {
    ...props,
    ready: true,
    view,
    snapshot: {
      name: "ルーム",
      gameId: "four-reversi",
      settings: null,
      status: "waiting",
      seatCount: 4,
      seats: [{ kind: "human", playerId: "host" }, null, null, null],
      hostId: "host",
      rated: null,
      tournament: null,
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
    },
  });
  const rect = (selector: string) =>
    screen.container.querySelector(selector)!.getBoundingClientRect();
  expect(rect(".top-card").top - rect("header").bottom).toBeCloseTo(
    rect(".status").top - rect(".bottom-card").bottom,
    0,
  );
  const board = rect(".board");
  const lobby = rect(".lobby");
  expect(lobby.top + lobby.height / 2).toBeCloseTo(board.top + board.height / 2, 0);
  expect(lobby.left + lobby.width / 2).toBeCloseTo(board.left + board.width / 2, 0);
});

test.each([
  [375, 548, 0, 52, 352],
  [375, 548, null, 52, 352],
  [390, 664, null, 52, 378],
  [1024, 900, 0, 48, 632],
] as const)(
  "%ix%i で 2 席の待合せの板を盤に収める（席 %s）",
  async (width, height, yourSeat, statusHeight, boardSize) => {
    await page.viewport(width, height);
    const screen = await render(RoomFrame, {
      ...props,
      ready: true,
      chat: () => true,
      view: {
        ...view,
        seatCount: 2,
        waiting: { ...view.waiting, note: "石の色（黒・白）は始めるときに抽選で決まります。" },
      },
      snapshot: {
        name: "とても長いルームの名前をここに入れてみる",
        gameId: "reversi",
        settings: null,
        status: "waiting",
        seatCount: 2,
        seats: [{ kind: "human", playerId: "host" }, null],
        hostId: "host",
        rated: null,
        tournament: null,
        yourSeat,
        leftSeats: [],
        readySeats: [],
        startsAt: null,
        lastMatch: null,
        disconnectedSeats: [],
        pendingSeats: [],
        game: null,
        version: "waiting",
        outcome: null,
      },
    });
    const rect = (selector: string) =>
      screen.container.querySelector(selector)!.getBoundingClientRect();
    const board = rect(".board");
    expect(rect(".status").height).toBe(statusHeight);
    expect(board.width).toBe(boardSize);
    expect(rect("header").height).toBe(48);
    expect(screen.container.querySelector(".heading > .mobile") === null).toBe(width < 1024);
    expect(rect("h1").height).toBeLessThanOrEqual(48);
    const lobby = rect(".lobby");
    expect(lobby.height).toBeLessThan(350);
    expect(lobby.height).toBe(rect(".lobby .panel").height);
    expect(lobby.top).toBeGreaterThan(rect(".top-card").bottom);
    expect(lobby.bottom).toBeLessThan(rect(".bottom-card").top);
    expect(lobby.top + lobby.height / 2).toBeCloseTo(board.top + board.height / 2, 0);
    expect(lobby.left + lobby.width / 2).toBeCloseTo(board.left + board.width / 2, 0);
  },
);

test.each([
  [375, 500],
  [375, 548],
  [390, 664],
  [1024, 768],
  [1280, 800],
])("%ix%i で四人用の待合せを盤の上に収め、札にも駒台にもかけない", async (width, height) => {
  await page.viewport(width, height);
  for (const gameId of ["four-reversi", "four-gomoku", "four-shogi"]) {
    const screen = await render(RoomView, { roomId: "abc" });
    transport.snapshot?.(
      {
        name: "ルーム",
        gameId,
        settings: {
          mode: gameId === "four-shogi" ? "singles" : "doubles",
          timeControl: { mainMs: 300_000, byoyomiMs: 30_000 },
          // 設定の行のチップが最も多い形（シングルスで三人攻撃禁止を外した四人将棋）で測る。
          threePlayerAttackProhibited: gameId !== "four-shogi",
        },
        status: "waiting",
        seatCount: 4,
        seats: [{ kind: "human", playerId: "host" }, null, null, null],
        hostId: "host",
        rated: null,
        tournament: null,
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
      },
      0,
    );
    transport.connected?.(true);

    const panel = screen.getByRole("region", { name: "対局前の席" });
    await expect.element(panel).toBeVisible();
    const rect = (selector: string) =>
      screen.container.querySelector(selector)!.getBoundingClientRect();
    const lobby = rect(".lobby");
    const invite = panel
      .getByRole("button", { name: /友達を呼ぶ/ })
      .element()
      .getBoundingClientRect();
    const board = rect(".board");
    // スマホでは自分を左下に置き、盤の向きに合わせて時計回りに並べる（ADR 0074）。
    for (const [upper, lower, edge] of width >= 1024
      ? []
      : ([
          ["left", "bottom", "left"],
          ["top", "right", "right"],
        ] as const)) {
      const above = rect(`.${upper}-card`);
      const below = rect(`.${lower}-card`);
      expect(above[edge]).toBe(board[edge]);
      expect(below[edge]).toBe(board[edge]);
      expect(above.bottom).toBeLessThan(board.top);
      expect(below.top).toBeGreaterThan(board.bottom);
      for (const stand of screen.container.querySelectorAll(`.${upper}-stand, .${lower}-stand`)) {
        const box = stand.getBoundingClientRect();
        expect(box[edge]).toBe(board[edge]);
        expect(box.top).toBeGreaterThan(above.bottom);
        expect(box.bottom).toBeLessThan(below.top);
      }
    }
    expect(lobby.top).toBeGreaterThanOrEqual(board.top - 0.5);
    expect(lobby.bottom).toBeLessThanOrEqual(board.bottom + 0.5);
    for (const element of screen.container.querySelectorAll(
      "[data-room-card], [data-room-panel]",
    )) {
      const other = element.getBoundingClientRect();
      expect(
        other.bottom <= lobby.top ||
          other.top >= lobby.bottom ||
          other.right <= lobby.left ||
          other.left >= lobby.right,
      ).toBe(true);
    }
    // ホストの「設定を変える」は設定の行の右に置き、板からはみ出さず、最初の席の行にかけない（ADR 0196）。
    const edit = panel
      .getByRole("button", { name: "設定を変える" })
      .element()
      .getBoundingClientRect();
    expect(edit.right).toBeLessThanOrEqual(lobby.right);
    expect(edit.bottom).toBeLessThanOrEqual(rect(".lobby .row").top);
    // 最後の席の行と「友達を呼ぶ」の間は、低い板（330px 未満）では --s2、ほかでは --s3 を必ず空ける。
    // 板の余りは文字の行の高さで変わるので、余りに頼らない。
    const style = getComputedStyle(panel.element());
    const gap = parseFloat(style.getPropertyValue(lobby.height < 330 ? "--s2" : "--s3"));
    expect(invite.top - rect(".lobby .row:nth-last-child(2)").bottom).toBeGreaterThanOrEqual(gap);
    expect(invite.bottom).toBeLessThan(lobby.bottom);
    const actions = rect(".lobby .actions");
    const toggle = panel.getByRole("button", { name: "人が来たら通知" }).element();
    const button = toggle.getBoundingClientRect();
    expect(actions.bottom).toBeLessThanOrEqual(rect(".lobby .panel").bottom);
    expect(button.right).toBeLessThanOrEqual(actions.right);
    expect(button.top).toBe(invite.top);
    const label = toggle.querySelector(".label")!;
    const range = document.createRange();
    range.selectNodeContents(label);
    expect(range.getClientRects()).toHaveLength(1);
    expect(range.getBoundingClientRect().right).toBeLessThanOrEqual(button.right);
    await screen.unmount();
  }
});

// 帯のボタン（play.actions）はどのゲームでも渡せる。帯の高さは変えず、文とボタンを 1 行に並べるので、
// 盤は大きさを変えず、帯も札に重ならないことを確かめる（ADR 0160）。
test("375x548 で 4 席のゲームが帯にボタンを渡しても、帯を 52px の 1 行にして盤を縮めない", async () => {
  await page.viewport(375, 548);
  const screen = await render(RoomFrame, {
    ...props,
    ready: true,
    view: {
      ...view,
      board: { render: createRawSnippet(() => ({ render: () => "<div></div>" })) },
      play: { allowResign: true, actions: [{ label: "提案する", onclick: () => {} }] },
    },
    snapshot: {
      name: "ルーム",
      gameId: "four-reversi",
      settings: null,
      status: "playing",
      seatCount: 4,
      seats: [
        { kind: "human", playerId: "host" },
        { kind: "human", playerId: "p1" },
        { kind: "human", playerId: "p2" },
        { kind: "human", playerId: "p3" },
      ],
      hostId: "host",
      rated: null,
      tournament: null,
      yourSeat: 0,
      leftSeats: [],
      readySeats: [],
      startsAt: null,
      lastMatch: null,
      disconnectedSeats: [],
      pendingSeats: [0],
      game: null,
      version: "playing",
      outcome: null,
    },
  });
  await expect.element(screen.getByRole("button", { name: "提案する" })).toBeVisible();
  const rect = (selector: string) =>
    screen.container.querySelector(selector)!.getBoundingClientRect();
  const status = rect(".status");
  expect(status.height).toBe(52);
  expect(rect(".board").width).toBe(352);
  const button = screen.getByRole("button", { name: "提案する" }).element().getBoundingClientRect();
  expect(button.top).toBeGreaterThanOrEqual(status.top);
  expect(button.bottom).toBeLessThanOrEqual(status.bottom);
  expect(status.bottom).toBe(548);
  expect(status.top).toBeGreaterThanOrEqual(rect(".bottom-card").bottom);
  expect(status.top).toBeGreaterThanOrEqual(rect(".left-card").bottom);
  expect(document.documentElement.scrollHeight).toBe(548);
});

// 練習の終局で結果を出しても、閉じて帯に「結果を見る」「対局を始める」を並べても、
// 帯の高さは対局中と同じで、盤と札は 1px も動かない（ADR 0160）。
test.each([
  { width: 375, height: 548, seatCount: 4 },
  { width: 390, height: 664, seatCount: 4 },
  { width: 390, height: 664, seatCount: 2 },
])(
  "$widthx$height の練習（$seatCount 席）で、対局中・結果を出した後・閉じた後の盤と札の位置を変えない",
  async ({ width, height, seatCount }) => {
    await page.viewport(width, height);
    const seats = Array.from({ length: seatCount }, (_, seat) =>
      seat === 0
        ? ({ kind: "human", playerId: "me" } as const)
        : ({ kind: "cpu", level: 1 } as const),
    );
    const playing: RoomSnapshot = {
      name: "",
      gameId: seatCount === 4 ? "four-reversi" : "reversi",
      settings: null,
      status: "playing",
      seatCount,
      seats,
      hostId: "me",
      rated: null,
      tournament: null,
      yourSeat: 0,
      leftSeats: [],
      readySeats: [],
      startsAt: null,
      lastMatch: null,
      disconnectedSeats: [],
      pendingSeats: [0],
      game: null,
      version: "playing",
      outcome: null,
    };
    const finishedView: GameView = {
      ...view,
      seatCount,
      board: { render: createRawSnippet(() => ({ render: () => "<div></div>" })) },
      result: {
        summary: { kind: "neutral", text: "盤が埋まりました" },
        notes: new Map(),
        draw: false,
      },
    };
    const screen = await render(RoomFrame, {
      ...props,
      ready: true,
      view: finishedView,
      snapshot: playing,
      practice: { player: { name: "プレイヤー" }, rematch: () => {} },
    });
    const selectors = [".board", ".top-card", ".bottom-card", ".left-card", ".right-card"];
    const positions = () =>
      selectors.flatMap((selector) => {
        const element = screen.container.querySelector(selector);
        if (!element) return [];
        const rect = element.getBoundingClientRect();
        return [
          { selector, top: rect.top, left: rect.left, width: rect.width, height: rect.height },
        ];
      });
    const before = positions();
    await screen.rerender({
      snapshot: {
        ...playing,
        status: "finished",
        pendingSeats: [],
        version: "finished",
        outcome: {
          detail: null,
          placements: seats.map((_, seat) => ({ seat, rank: seat + 1 })),
        },
      },
    });
    const sheet = screen.getByRole("button", { name: "閉じる", exact: true });
    await expect.element(sheet).toBeVisible();
    expect(positions()).toEqual(before);
    await sheet.click();
    await expect.element(screen.getByRole("button", { name: "対局を始める" })).toBeVisible();
    expect(positions()).toEqual(before);
    const status = screen.container.querySelector(".status")!.getBoundingClientRect();
    expect(status.bottom).toBe(height);
    expect(document.documentElement.scrollHeight).toBe(height);
  },
);
