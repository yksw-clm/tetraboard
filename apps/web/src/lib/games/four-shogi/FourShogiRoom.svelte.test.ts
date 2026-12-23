import { invalidateAll } from "$app/navigation";
import { expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import type { RoomSnapshot } from "@tetraboard/realtime-api";
import RoomView from "#lib/room/RoomView.svelte";
import RoomPage from "../../../routes/rooms/[roomId]/+page.svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 実際のレイアウトと同じトークンを使う。
import "@tetraboard/ui/tokens.css";

const transport = vi.hoisted(() => ({
  suspended: undefined as (() => void) | undefined,
  snapshot: undefined as ((snapshot: RoomSnapshot, offset: number) => void) | undefined,
}));
vi.mock("$app/navigation", () => ({
  invalidateAll: vi.fn<() => Promise<void>>(async () => {}),
  goto: vi.fn<() => void>(),
  afterNavigate: vi.fn<typeof import("$app/navigation").afterNavigate>(),
}));
vi.mock("$app/state", () => ({
  page: { params: { roomId: "abc" }, url: new URL("https://tetraboard.net/rooms/abc") },
}));
vi.mock("#lib/room/connection.ts", () => ({
  connectRoom: (
    _roomId: string,
    events: {
      suspended: () => void;
      snapshot: typeof transport.snapshot;
      connected: (ready: boolean) => void;
    },
  ) => {
    transport.suspended = events.suspended;
    transport.snapshot = (snapshot, offset) => {
      events.snapshot?.(snapshot, offset);
      events.connected(true);
    };
    return { close: vi.fn<() => void>() };
  },
}));
const waiting: RoomSnapshot = {
  name: "ルーム",
  gameId: "four-shogi",
  settings: null,
  hostId: "player0000",
  rated: null,
  seatCount: 4,
  seats: [
    { kind: "human", playerId: "player0000" },
    { kind: "cpu", level: 1 },
    { kind: "cpu", level: 2 },
    { kind: "cpu", level: 3 },
  ],
  status: "waiting",
  yourSeat: 0,
  leftSeats: [],
  readySeats: [],
  startsAt: null,
  disconnectedSeats: [],
  pendingSeats: [],
  game: null,
  version: "waiting",
  outcome: null,
};
const playing: RoomSnapshot = {
  ...waiting,
  status: "playing",
  version: "playing",
  pendingSeats: [0],
  game: {
    mode: "singles",
    sides: ["west", "south", "north", "east"],
    turn: "west",
    board: [],
    eliminations: [],
    hands: {},
    legalActions: [],
    forbiddenActions: [],
    clock: {
      timeControl: { mainMs: 300000, byoyomiMs: 30000 },
      remainingMs: [300000, 300000, 300000, 300000],
      running: null,
    },
  },
};
const shogiShape = { gameId: "four-shogi", seatCount: 4 };

test("待合せのモバイル見出しと札の時計に作成時の設定を出す", async () => {
  await page.viewport(390, 844);
  const screen = await render(RoomView, { roomId: "abc", shape: shogiShape });
  transport.snapshot?.(
    {
      ...waiting,
      settings: {
        mode: "doubles",
        threePlayerAttackProhibited: true,
        timeControl: { mainMs: 60_000, byoyomiMs: 0 },
      },
    },
    0,
  );
  await expect
    .element(screen.getByRole("banner").getByText("ルーム abc・1分＋秒読みなし"))
    .toBeVisible();
  await expect.element(screen.getByText("01:00", { exact: true }).first()).toBeVisible();
  await expect
    .element(screen.getByText("ダブルス: 2 人ずつのチームで戦います。", { exact: false }))
    .toBeVisible();
});

test.each([
  { width: 1440, height: 900, boardSize: 627, shape: null },
  { width: 390, height: 844, boardSize: 378, shape: null },
  { width: 1440, height: 900, boardSize: 627, shape: shogiShape },
  { width: 390, height: 844, boardSize: 378, shape: shogiShape },
])(
  "$width px の盤と札の位置を読み込み前後で維持する（形 $shape）",
  async ({ width: viewportWidth, height: viewportHeight, boardSize, shape }) => {
    await page.viewport(viewportWidth, viewportHeight);
    const screen = await render(RoomView, { roomId: "abc", shape });
    const layout = () =>
      [...screen.container.querySelectorAll("[data-room-board], [data-room-card]")].map(
        (element) => {
          const { x, y, width, height } = element.getBoundingClientRect();
          return { x, y, width, height };
        },
      );
    const initial = layout();
    expect(initial).toHaveLength(5);
    expect(screen.container.querySelector("[data-room-board]")?.getBoundingClientRect().width).toBe(
      boardSize,
    );
    transport.snapshot?.(waiting, 0);
    await expect.element(screen.getByRole("heading", { name: "ルーム 4/4人" })).toBeVisible();
    expect(screen.container.querySelectorAll(".direction")).toHaveLength(0);
    // スマホでは舞台を上下の帯の間で中央に置く（ADR 0099）。席に着いた人の待合せの帯は 88px で、
    // 読み込み中と対局中の 52px より高いので、その差の半分だけ舞台が上に動く。横の位置と大きさは変えない。
    const shift = viewportWidth < 1024 ? (52 - 88) / 2 : 0;
    expect(layout()).toEqual(initial.map((rect) => ({ ...rect, y: rect.y + shift })));
    transport.snapshot?.(playing, 0);
    await expect.element(screen.getByText("手番", { exact: true })).toBeVisible();
    expect(screen.container.querySelectorAll(".direction")).toHaveLength(4);
    expect(layout()).toEqual(initial);
  },
);

test.each([
  [1024, 768],
  [1112, 834],
  [1280, 720],
  [1920, 1080],
  [390, 664],
  [375, 548],
  [360, 740],
])("%ix%i で札・駒台・盤・状態の帯と開始前の板を 1 画面に収める", async (width, height) => {
  await page.viewport(width, height);
  const screen = await render(RoomView, { roomId: "abc" });
  const inside = () => {
    const main = screen.container.querySelector("main")!;
    const status = screen.container.querySelector(".status")!.getBoundingClientRect();
    const parts = [
      ...screen.container.querySelectorAll(
        "[data-room-board], [data-room-card], .stage > [class$='-stand'], .lobby",
      ),
    ].map((element) => element.getBoundingClientRect());
    return {
      scroll: [
        document.documentElement.scrollHeight - innerHeight,
        document.documentElement.scrollWidth - innerWidth,
        main.scrollHeight - main.clientHeight,
        main.scrollWidth - main.clientWidth,
      ],
      status: status.bottom <= innerHeight,
      parts: parts.every(
        (rect) =>
          rect.top >= 0 && rect.left >= 0 && rect.right <= innerWidth && rect.bottom <= status.top,
      ),
    };
  };
  transport.snapshot?.({ ...waiting, seats: [waiting.seats[0]!, null, null, null] }, 0);
  await expect.element(screen.getByRole("heading", { name: "ルーム 1/4人" })).toBeVisible();
  expect(inside()).toEqual({ scroll: [0, 0, 0, 0], status: true, parts: true });
  transport.snapshot?.(playing, 0);
  await expect.element(screen.getByText("手番", { exact: true })).toBeVisible();
  expect(inside()).toEqual({ scroll: [0, 0, 0, 0], status: true, parts: true });
});

test("PC のヘッダーと対局中の札・状態・終局の文を描く", async () => {
  await page.viewport(1440, 900);
  const screen = await render(RoomView, { roomId: "abc" });
  transport.snapshot?.(waiting, 0);
  const header = screen.getByRole("banner");
  await expect.element(header.getByRole("button", { name: "退室" })).toBeVisible();
  await expect.element(header.getByText("5分＋秒読み30秒")).toBeVisible();
  await expect.element(header.getByText("ルーム abc", { exact: true })).toBeVisible();
  const ownTurn = {
    ...playing,
    game: {
      ...(playing.game as object),
      board: [[{ side: "west", kind: "silver", promoted: false }]],
    },
  };
  transport.snapshot?.(ownTurn, 0);
  await screen.getByRole("button", { name: "A1 西銀", exact: true }).click();
  await expect
    .element(screen.getByRole("status"))
    .toHaveTextContent("自分の番です。銀の動ける先を出しています");
  const cpuCard = screen.container.querySelector(".top-card");
  const level = () => cpuCard?.querySelector(".name .level")?.getBoundingClientRect().toJSON();
  expect(cpuCard?.querySelector(".name .level")?.textContent).toBe("つよい");
  const clockOffset = (selector: string) => {
    const card = screen.container.querySelector(selector)!;
    const clock = card.querySelector(".clock")!.getBoundingClientRect();
    const frame = card.getBoundingClientRect();
    return { top: clock.top - frame.top, right: frame.right - clock.right };
  };
  expect(clockOffset(".top-card")).toEqual(clockOffset(".bottom-card"));
  const initialLevel = level();
  transport.snapshot?.({ ...ownTurn, version: "cpu-turn", pendingSeats: [3] }, 0);
  await expect.element(screen.getByRole("status")).toHaveTextContent("CPU（つよい）さんの番です");
  expect(level()).toEqual(initialLevel);
  const elimination = { side: "west", reason: "resigned", seat: 0 };
  transport.snapshot?.(
    {
      ...ownTurn,
      version: "eliminated",
      pendingSeats: [3],
      game: { ...ownTurn.game, eliminations: [elimination] },
    },
    0,
  );
  await expect
    .element(screen.getByRole("status"))
    .toHaveTextContent("投了しました。ほかの人の対局は続いています");
  const card = screen.container.querySelector(".bottom-card .card")!;
  expect(card.querySelector(".line .chip")?.textContent).toBe("投了");
  expect(getComputedStyle(card).opacity).toBe("0.55");
  transport.snapshot?.(
    {
      ...ownTurn,
      status: "finished",
      version: "finished",
      pendingSeats: [],
      outcome: {
        detail: { reason: "last_player", eliminations: [elimination] },
        placements: [
          { seat: 0, rank: 4 },
          { seat: 1, rank: 2 },
          { seat: 2, rank: 1 },
          { seat: 3, rank: 3 },
        ],
      },
    },
    0,
  );
  await expect
    .element(
      screen
        .getByRole("dialog")
        .getByText("最後まで残ったCPU（ふつう）さんの勝ちです。", { exact: true }),
    )
    .toBeVisible();
});

test("共通の読み込み画面から登録されたゲームの見出しと画像に切り替える", async () => {
  const screen = await render(RoomView, { roomId: "abc" });
  await expect.element(screen.getByRole("heading", { name: "ルーム", exact: true })).toBeVisible();
  expect(document.head.querySelectorAll('link[rel="preload"][as="image"]')).toHaveLength(0);

  transport.snapshot?.({ ...waiting, gameId: "unregistered" }, 0);
  await expect
    .element(screen.getByRole("status"))
    .toHaveTextContent("このルームのゲームは表示できません。");

  transport.snapshot?.(waiting, 0);
  await expect
    .element(screen.getByRole("banner").getByRole("heading", { name: waiting.name }))
    .toBeVisible();
  expect(document.head.querySelectorAll('link[rel="preload"][as="image"]')).toHaveLength(2);
});

test("ルームのメタデータはサーバーで読んだゲームを使い、ルーム名を含めない", async () => {
  const screen = await render(RoomPage, {
    data: {
      suspension: null,
      shape: shogiShape,
      players: new Map(),
      appearance: { shogi: "standard", reversi: "standard", gomoku: "standard" },
      premium: false,
      canSave: false,
    },
    params: { roomId: "abc" },
    form: undefined,
  });
  await expect.element(screen.getByRole("heading", { name: "四人将棋" })).toBeVisible();
  expect(document.title).toBe("四人将棋のルーム | TetraBoard");
  expect(document.head.querySelectorAll('link[rel="preload"][as="image"]')).toHaveLength(2);

  const name = "非公開にしたい名前のルーム";
  transport.snapshot?.({ ...waiting, name }, 0);
  await expect.element(screen.getByRole("banner").getByRole("heading", { name })).toBeVisible();
  expect(document.title).toBe("四人将棋のルーム | TetraBoard");
  expect(document.head.innerHTML).not.toContain(name);
  expect(document.head.querySelector('meta[name="robots"]')?.getAttribute("content")).toBe(
    "noindex",
  );
});

test("利用停止中のルームでも帯を出さず、ヘッダーの高さを変えない", async () => {
  await page.viewport(390, 664);
  const data = {
    suspension: null,
    shape: shogiShape,
    players: new Map(),
    appearance: { shogi: "standard", reversi: "standard", gomoku: "standard" },
    premium: false,
    canSave: false,
  };
  const screen = await render(RoomPage, { data, params: { roomId: "abc" }, form: undefined });
  const header = screen.getByRole("banner");
  await expect.element(header).toBeVisible();
  const height = getComputedStyle(header.element()).getPropertyValue("--top-height").trim();
  await screen.rerender({ data: { ...data, suspension: { reason: "spam", endsAt: null } } });
  await expect
    .element(screen.getByText("利用を止めています", { exact: true }))
    .not.toBeInTheDocument();
  expect(getComputedStyle(header.element()).getPropertyValue("--top-height").trim()).toBe(height);
});

test("接続の利用停止の通知で、読み直した停止をシートに出す", async () => {
  const data = {
    suspension: null,
    shape: shogiShape,
    players: new Map(),
    appearance: { shogi: "standard", reversi: "standard", gomoku: "standard" },
    premium: false,
    canSave: false,
  };
  const screen = await render(RoomPage, {
    data,
    params: { roomId: "abc" },
    form: undefined,
  });
  vi.mocked(invalidateAll).mockImplementationOnce(async () => {
    await screen.rerender({ data: { ...data, suspension: { reason: "spam", endsAt: null } } });
  });
  transport.suspended?.();
  const sheet = screen.getByRole("dialog", { name: "いまは対局できません" });
  await expect.element(sheet.getByText("宣伝・スパム")).toBeVisible();
  expect(invalidateAll).toHaveBeenCalled();
});

test.each([
  ["four-shogi", 4, false, false],
  ["reversi", 2, false, false],
  ["reversi", 2, true, true],
  ["four-shogi", 4, true, true],
] as const)(
  "%s の見た目メニューを判定する（%i 席、保存 %s）",
  async (gameId, seatCount, canSave, visible) => {
    await page.viewport(390, 664);
    const screen = await render(RoomPage, {
      data: {
        suspension: null,
        shape: { gameId, seatCount },
        players: new Map(),
        appearance: { shogi: "standard", reversi: "standard", gomoku: "standard" },
        premium: false,
        canSave,
      },
      params: { roomId: "abc" },
      form: undefined,
    });
    transport.snapshot?.(
      { ...waiting, gameId, seatCount, seats: waiting.seats.slice(0, seatCount) },
      0,
    );
    await screen.getByRole("button", { name: "メニュー", exact: true }).click();
    const name = gameId === "four-shogi" ? "盤と駒の見た目" : "盤と石の見た目";
    const entry = screen.getByRole("button", { name });
    await expect.poll(() => entry.query()?.checkVisibility() ?? false).toBe(visible);
    if (visible) await entry.click();
    const dialog = screen.getByRole("dialog", { name });
    await expect.poll(() => dialog.query()?.checkVisibility() ?? false).toBe(visible);
  },
);
