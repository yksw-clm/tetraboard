import { invalidateAll } from "$app/navigation";
import { afterEach, expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import type { RoomSnapshot } from "@tetraboard/realtime-api";
import type { RoomCommand, UpdateSettingsCommand } from "#lib/room/connection.ts";
import { createRawSnippet, tick } from "svelte";
import { tactics, type TacticId } from "@tetraboard/four-shogi/tactics-table";
import FourShogiRoom from "./FourShogiRoom.svelte";
import RoomView from "#lib/room/RoomView.svelte";
import RoomPage from "../../../routes/rooms/[roomId]/+page.svelte";
// oxlint-disable-next-line import/no-unassigned-import -- 実際のレイアウトと同じトークンを使う。
import "@tetraboard/ui/tokens.css";

const transport = vi.hoisted(() => ({
  act: vi.fn<(action: unknown) => void>(),
  send: vi.fn<(command: RoomCommand) => boolean>(() => true),
  updateSettings: vi.fn<(command: UpdateSettingsCommand) => Promise<boolean>>(),
  connected: undefined as ((ready: boolean) => void) | undefined,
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
    transport.connected = events.connected;
    transport.suspended = events.suspended;
    transport.snapshot = (snapshot, offset) => {
      events.snapshot?.(snapshot, offset);
      events.connected(true);
    };
    return {
      act: transport.act,
      send: transport.send,
      updateSettings: transport.updateSettings,
      close: vi.fn<() => void>(),
    };
  },
}));
const waiting: RoomSnapshot = {
  name: "ルーム",
  gameId: "four-shogi",
  settings: null,
  hostId: "player0000",
  rated: null,
  tournament: null,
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
  lastMatch: null,
  disconnectedSeats: [],
  pendingSeats: [],
  game: null,
  version: "waiting",
  outcome: null,
};
const playing = {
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
    drawProposals: [],
    hands: {},
    legalActions: [],
    forbiddenActions: [],
    clock: {
      timeControl: { mainMs: 300000, byoyomiMs: 30000 },
      remainingMs: [300000, 300000, 300000, 300000],
      running: null,
    },
  },
} satisfies RoomSnapshot;
const humanMatch = {
  ...playing,
  seats: [0, 1, 2, 3].map((seat) => ({ kind: "human" as const, playerId: `player000${seat}` })),
};
const shogiShape = { gameId: "four-shogi", seatCount: 4 };

const editableSettings = {
  mode: "doubles",
  threePlayerAttackProhibited: false,
  timeControl: { mainMs: 300_000, byoyomiMs: 30_000 },
};
const fasterSettings = {
  ...editableSettings,
  timeControl: { mainMs: 180_000, byoyomiMs: 10_000 },
};

test("待機中のホストは現在の設定を編集でき、ダブルスでは三人攻撃禁止の値を保持する", async () => {
  await page.viewport(375, 548);
  const screen = await render(RoomView, { roomId: "abc" });
  const edit = screen.getByRole("button", { name: "設定を変える" });
  transport.snapshot?.({ ...waiting, settings: editableSettings, yourSeat: null }, 0);
  await expect.element(screen.getByText("5分＋30秒", { exact: true })).toBeVisible();
  await expect.element(edit).not.toBeInTheDocument();
  transport.snapshot?.({ ...waiting, settings: editableSettings }, 0);
  await edit.click();
  const dialog = screen.getByRole("dialog", { name: "ルームの設定" });
  const name = dialog.getByRole("textbox", { name: "ルーム名" });
  const confirm = dialog.getByRole("button", { name: "この設定にする" });
  await expect.element(name).toHaveValue(waiting.name);
  for (const label of ["ダブルス", "5分", "30秒"])
    await expect.element(dialog.getByRole("radio", { name: label, exact: true })).toBeChecked();
  const restriction = dialog.getByRole("radio", { name: "入れない" });
  await expect.element(restriction).toBeChecked();
  await expect.element(restriction).toBeDisabled();
  await expect.element(screen.getByText("三人攻撃あり")).not.toBeInTheDocument();
  await dialog.getByRole("radio", { name: "シングルス" }).click();
  await expect.element(restriction).toBeChecked();
  await expect.element(restriction).toBeEnabled();
  await dialog.getByRole("radio", { name: "ダブルス" }).click();
  await name.fill("明日の対局");
  await dialog.getByRole("radio", { name: "3分", exact: true }).click();
  transport.updateSettings.mockReset().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  await confirm.click();
  await expect.element(dialog.getByRole("alert")).toHaveTextContent("設定を変えられませんでした。");
  await confirm.click();
  await expect.element(dialog).not.toBeInTheDocument();
  expect(transport.updateSettings).toHaveBeenLastCalledWith({
    type: "updateSettings",
    name: "明日の対局",
    settings: { ...editableSettings, timeControl: { mainMs: 180_000, byoyomiMs: 30_000 } },
  });
  await edit.click();
  await expect.element(dialog).toBeVisible();
  transport.snapshot?.({ ...waiting, settings: editableSettings, hostId: "another-player" }, 0);
  await expect.element(dialog).not.toBeInTheDocument();
});

test("名前だけの変更では知らせず、持ち時間の変更と準備完了の解除を知らせる", async () => {
  await page.viewport(375, 548);
  const screen = await render(RoomView, { roomId: "abc" });
  const guest = {
    ...waiting,
    seats: humanMatch.seats,
    yourSeat: 1,
    readySeats: [1],
    settings: editableSettings,
  };
  const notice = screen.getByText(/持ち時間が 3分＋10秒 に変わりました。/);
  transport.snapshot?.(guest, 0);
  await expect.element(screen.getByText("05:00", { exact: true }).first()).toBeVisible();
  transport.snapshot?.({ ...guest, name: "新しいルーム名" }, 0);
  await expect
    .element(screen.getByRole("banner").getByRole("heading", { name: "新しいルーム名" }))
    .toBeVisible();
  await expect.element(notice).not.toBeInTheDocument();
  transport.snapshot?.({ ...guest, readySeats: [], settings: fasterSettings }, 0);
  await expect.element(notice).toBeVisible();
  await expect.element(screen.getByText("準備完了を外しました。", { exact: false })).toBeVisible();
  await expect.element(screen.getByText("設定を確かめて、準備完了を押してください")).toBeVisible();
  await expect.element(screen.getByText("3分＋10秒", { exact: true })).toHaveClass("changed");
  await expect.element(screen.getByText("03:00", { exact: true }).first()).toBeVisible();

  const ready = screen.getByRole("button", { name: "準備完了", exact: true });
  await expect.element(ready).toHaveClass("review-settings");
  await ready.click();
  await expect.element(notice).not.toBeInTheDocument();
  await expect.element(screen.getByText("3分＋10秒", { exact: true })).not.toHaveClass("changed");
  expect(transport.send).toHaveBeenLastCalledWith({ type: "ready", ready: true });
});

test("結果を閉じるまで終局時の設定と札の時計を表示する", async () => {
  await page.viewport(1200, 900);
  const screen = await render(RoomView, { roomId: "abc" });
  const spectator = { ...waiting, yourSeat: null, settings: editableSettings };
  transport.snapshot?.(
    {
      ...playing,
      ...spectator,
      status: "finished",
      version: "finished",
      game: playing.game,
      outcome: {
        detail: { reason: "last_player", eliminations: [] },
        placements: [0, 1, 2, 3].map((seat) => ({ seat, rank: seat + 1 })),
      },
    },
    0,
  );
  const dialog = screen.getByRole("dialog", { name: "対局終了" });
  await expect.element(dialog).toBeVisible();
  transport.snapshot?.(spectator, 0);
  transport.snapshot?.({ ...spectator, settings: fasterSettings }, 0);
  await tick();

  expect(
    [...screen.container.querySelectorAll(".header-chip")].map((chip) => chip.textContent),
  ).toContain("5分＋秒読み30秒");
  expect(screen.container.querySelector(".bottom-card .clock")?.textContent).toContain("05:00");
  expect(screen.container.querySelector(".board.waiting")).toBeNull();
  await expect.element(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "閉じる" }).click();
  await expect.element(screen.getByText("3分＋10秒", { exact: true })).toBeVisible();
  await expect.element(screen.getByText("03:00", { exact: true }).first()).toBeVisible();
  await expect.element(screen.getByText("持ち時間が 3分＋10秒 に変わりました。")).toBeVisible();
  await expect
    .element(screen.getByText("準備完了を外しました。", { exact: false }))
    .not.toBeInTheDocument();
});

test("自分の手番に引分を提案・取消・同意でき、提案者の札に印を出す", async () => {
  const screen = await render(RoomView, { roomId: "abc" });
  const button = (name: string) => screen.getByRole("button", { name, exact: true });
  const resign = button("投了");
  transport.act.mockClear();
  transport.snapshot?.(humanMatch, 0);
  await button("引分を提案").click();
  await expect.element(screen.getByRole("dialog")).not.toBeInTheDocument();

  transport.snapshot?.(
    {
      ...humanMatch,
      version: "own-proposal",
      game: { ...humanMatch.game, drawProposals: ["west"] },
    },
    0,
  );
  const ownNote = screen.getByText("引分", { exact: true });
  await expect.element(ownNote).toBeVisible();
  expect(ownNote.element().closest(".bottom-card")).not.toBeNull();
  expect(ownNote.element().getAttribute("aria-hidden")).toBe("true");
  const spoken = ownNote.element().parentElement!.querySelector(".note-spoken")!;
  expect(spoken.textContent).toBe("引分を提案中");
  expect(spoken.closest('[aria-hidden="true"]')).toBeNull();
  await expect.element(resign).toBeEnabled();
  await button("提案を取り消す").click();

  transport.snapshot?.(
    {
      ...humanMatch,
      version: "other-proposal",
      game: { ...humanMatch.game, drawProposals: ["south"] },
    },
    0,
  );
  await button("引分に同意").click();
  expect(ownNote.element().closest("[data-room-card]")).not.toBeNull();
  expect(ownNote.element().closest(".bottom-card")).toBeNull();
  expect(transport.act.mock.calls).toEqual([
    [{ type: "draw", proposed: true }],
    [{ type: "draw", proposed: false }],
    [{ type: "draw", proposed: true }],
  ]);
});

test("手番外では引分と投了のボタンを押せない", async () => {
  const screen = await render(RoomView, { roomId: "abc" });
  transport.snapshot?.(
    {
      ...humanMatch,
      pendingSeats: [1],
      game: { ...humanMatch.game, turn: "south" },
    },
    0,
  );
  for (const name of ["引分を提案", "投了"]) {
    await expect.element(screen.getByRole("button", { name, exact: true })).toBeDisabled();
  }
});

test.each([
  {
    scene: "ダブルス",
    visible: true,
    snapshot: { ...humanMatch, game: { ...humanMatch.game, mode: "doubles" } },
  },
  {
    scene: "生存している CPU がいる",
    visible: false,
    snapshot: {
      ...humanMatch,
      seats: [...humanMatch.seats.slice(0, 3), { kind: "cpu", level: 1 }],
    },
  },
  {
    scene: "CPU の席がすべて脱落",
    visible: true,
    snapshot: {
      ...playing,
      seats: [...humanMatch.seats.slice(0, 2), ...playing.seats.slice(2)],
      game: {
        ...playing.game,
        eliminations: [
          { side: "north", reason: "resigned", rank: 4 },
          { side: "east", reason: "resigned", rank: 3 },
        ],
      },
    },
  },
  {
    scene: "レート戦",
    visible: false,
    snapshot: {
      ...humanMatch,
      rated: { aborted: false, saved: false, startDeadline: null, seats: [], result: null },
    },
  },
  { scene: "観戦", visible: false, snapshot: { ...humanMatch, yourSeat: null } },
  {
    scene: "自分が脱落",
    visible: false,
    snapshot: {
      ...humanMatch,
      pendingSeats: [1],
      game: {
        ...humanMatch.game,
        turn: "south",
        eliminations: [{ side: "west", reason: "resigned", rank: 4 }],
      },
    },
  },
] satisfies { scene: string; visible: boolean; snapshot: RoomSnapshot }[])(
  "$scene のときに引分のボタンの表示を切り替える",
  async ({ snapshot, visible }) => {
    const screen = await render(RoomView, { roomId: "abc" });
    transport.snapshot?.(snapshot, 0);
    await expect.element(screen.getByText("西", { exact: true })).toBeVisible();
    const draw = screen.getByRole("button", { name: /引分を提案|引分に同意|提案を取り消す/ });
    expect(draw.query()?.matches(":enabled")).toBe(visible ? true : undefined);
  },
);

test("脱落した人の駒台の持ち駒は、盤上の駒と同じく薄くする", async () => {
  const screen = await render(RoomView, { roomId: "abc" });
  transport.snapshot?.(
    {
      ...playing,
      game: {
        ...playing.game,
        // 持ち主ごとに歩の枚数を変えて、どの駒台かを見分ける
        hands: { west: { pawn: 1 }, south: { pawn: 2 }, north: { pawn: 3 }, east: { pawn: 4 } },
        eliminations: [{ side: "north", reason: "resigned", rank: 4 }],
      },
    },
    0,
  );
  await expect.element(screen.getByRole("button", { name: "歩 3枚" })).toBeVisible();
  const opacity = (name: string) =>
    getComputedStyle(screen.getByRole("button", { name }).element()).opacity;
  expect(opacity("歩 3枚")).toBe("0.6");
  for (const name of ["歩 1枚", "歩 2枚", "歩 4枚"]) expect(opacity(name)).toBe("1");
});

test("全員の合意で終局すると引き分けとして表示する", async () => {
  const screen = await render(RoomView, { roomId: "abc" });
  transport.snapshot?.(
    {
      ...humanMatch,
      status: "finished",
      pendingSeats: [],
      game: { ...humanMatch.game, turn: null, drawProposals: humanMatch.game.sides },
      outcome: {
        detail: { reason: "agreement", eliminations: [] },
        placements: humanMatch.seats.map((_, seat) => ({ seat, rank: 1 })),
      },
    },
    0,
  );
  const dialog = screen.getByRole("dialog", { name: "対局終了" });
  await expect.element(dialog.getByText("合意により引き分けです。")).toBeVisible();
  for (const row of dialog.getByRole("listitem").all()) {
    await expect.element(row.getByText("引き分け", { exact: true })).toBeVisible();
  }
  // 見出しと 4 人の行。全員が同じ順位なので、見出しも順位でなく「引き分け」にする。
  expect(dialog.getByText("引き分け", { exact: true }).all()).toHaveLength(5);
  expect(dialog.element().querySelector(".rank")?.textContent?.trim()).toBe("引き分け");
  expect(screen.container.querySelector(".chip.note")).toBeNull();
});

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
    // 席に着いた人の待合せの帯も、読み込み中と対局中と同じ高さなので、舞台は動かない（ADR 0163）。
    expect(layout()).toEqual(initial);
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
      game: {
        ...ownTurn.game,
        board: [
          [
            { side: "west", kind: "silver", promoted: false },
            { side: "west", kind: "king", promoted: false },
          ],
        ],
        eliminations: [elimination],
      },
    },
    0,
  );
  await expect
    .element(screen.getByRole("status"))
    .toHaveTextContent("投了しました。ほかの人の対局は続いています");
  await expect
    .element(screen.getByRole("button", { name: "B1 西裏王", exact: true }))
    .toBeInTheDocument();
  await expect
    .element(screen.getByRole("button", { name: "A1 西銀", exact: true }))
    .toBeInTheDocument();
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
      guest: false,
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
    guest: false,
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
    guest: false,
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
        guest: false,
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

afterEach(() => vi.unstubAllGlobals());

function tacticSnapshot(base: RoomSnapshot, id: TacticId | null, side = "south"): RoomSnapshot {
  const original = playing.game;
  const board = Array.from({ length: 9 }, () =>
    Array<{ kind: string; side: string } | null>(9).fill(null),
  );
  for (const { square, kind } of tactics.find((tactic) => tactic.id === id)?.pieces ?? []) {
    const { x, y } = square;
    if (side === "south") board[y]![x] = { kind, side };
    else board[8 - y]![8 - x] = { kind, side };
  }
  return {
    ...base,
    version: `${id}-${side}`,
    game: {
      ...original,
      board,
      sides: ["south", "west", "north", "east"],
      turn: "south",
    },
  };
}

async function receive(snapshot: RoomSnapshot) {
  transport.snapshot?.(snapshot, 0);
  await tick();
}

function mockTacticHistory(used: TacticId[]) {
  const load = vi.fn<typeof globalThis.fetch>(async () => Response.json({ used }));
  const original = globalThis.fetch;
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
    input === "/api/account/tactics" ? load(input) : original(input, init),
  );
  return load;
}

test("接続直後と相手の戦法は知らせず、自分の新しい戦法を局に一度だけ知らせる", async () => {
  const fetch = mockTacticHistory(["lower-gold"]);
  await import("#lib/tactics/room-notices.ts");
  const screen = await render(RoomView, { roomId: "abc" });
  const notice = screen.getByText("はじめての戦法 図鑑に載りました");
  await receive(tacticSnapshot(humanMatch, "e-shape"));
  await expect.element(screen.getByRole("button", { name: "投了" })).toBeEnabled();
  await expect.element(notice).not.toBeInTheDocument();
  await receive(tacticSnapshot(humanMatch, "right-king", "north"));
  expect(fetch).not.toHaveBeenCalled();
  await receive(tacticSnapshot(humanMatch, "e-shape"));
  await expect.element(notice).toBeVisible();
  expect(fetch.mock.calls).toHaveLength(1);
  expect(fetch).toHaveBeenCalledWith("/api/account/tactics");

  transport.connected?.(false);
  await tick();
  await receive(tacticSnapshot(humanMatch, "tenshukaku"));
  await expect.element(notice).not.toBeInTheDocument();
  await receive(tacticSnapshot(humanMatch, "e-shape"));
  await expect.element(notice).not.toBeInTheDocument();
  await receive(tacticSnapshot(humanMatch, "lower-gold"));
  await expect.element(screen.getByText("戦法を組みました", { exact: true })).toBeVisible();
  expect(fetch.mock.calls).toHaveLength(1);
});

test("CPU のふつうの対局では初めてを読まない", async () => {
  const fetch = mockTacticHistory([]);
  await import("#lib/tactics/room-notices.ts");
  const screen = await render(RoomView, { roomId: "abc" });
  await receive(tacticSnapshot(playing, null));
  await expect.element(screen.getByRole("button", { name: "投了" })).toBeEnabled();
  await receive(tacticSnapshot(playing, "e-shape"));
  await expect.element(screen.getByText("戦法を組みました", { exact: true })).toBeVisible();
  expect(fetch).not.toHaveBeenCalled();
});

test("練習の GameView には戦法の知らせを渡さない", async () => {
  const fetch = mockTacticHistory([]);
  const screen = await render(FourShogiRoom, {
    snapshot: tacticSnapshot(humanMatch, null),
    ready: true,
    serverTime: 0,
    selectionEpoch: 0,
    act: () => {},
    children: createRawSnippet<[import("#lib/room/game-view.ts").GameView]>((view) => ({
      render: () => `<p>${view().notice?.text ?? "知らせなし"}</p>`,
    })),
  });
  await screen.rerender({ snapshot: tacticSnapshot(humanMatch, "e-shape"), selectionEpoch: 1 });
  await expect.element(screen.getByText("知らせなし")).toBeVisible();
  expect(fetch).not.toHaveBeenCalled();
});

test.each([375, 1200])("三人攻撃ありを対局ヘッダーに表示する（幅 %i）", async (width) => {
  await page.viewport(width, 900);
  const screen = await render(RoomView, { roomId: "abc" });
  const settings = { ...editableSettings, mode: "singles" };
  transport.snapshot?.({ ...playing, settings }, 0);
  const label = screen
    .getByRole("banner")
    .getByText(width < 1024 ? /^三人攻撃あり・シングルス/ : "三人攻撃あり", { exact: true });
  await expect.element(label).toBeVisible();
  transport.snapshot?.(
    {
      ...playing,
      settings: { ...settings, threePlayerAttackProhibited: true },
    },
    0,
  );
  await expect
    .element(screen.getByRole("banner").getByText(/三人攻撃あり/))
    .not.toBeInTheDocument();
});
