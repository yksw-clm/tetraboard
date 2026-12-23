import type { RoomSnapshot } from "@tetraboard/realtime-api";
import { shogi } from "@tetraboard/shogi";
import { expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import RoomView from "#lib/room/RoomView.svelte";
import { enteringKing, inCheck, snapshotOf, start, waiting } from "./test-fixtures";
// oxlint-disable-next-line import/no-unassigned-import -- 実際のルームと同じトークンを使う。
import "@tetraboard/ui/tokens.css";

const transport = vi.hoisted(() => ({
  receive: undefined as ((snapshot: RoomSnapshot, ready?: boolean) => void) | undefined,
  act: vi.fn<(action: unknown) => void>(),
  send: vi.fn<(command: unknown) => void>(),
}));
vi.mock("$app/navigation", () => ({ goto: vi.fn<() => void>() }));
vi.mock("#lib/room/connection.ts", () => ({
  connectRoom: (
    _id: string,
    events: {
      snapshot: (value: RoomSnapshot, offset: number) => void;
      connected: (ready: boolean) => void;
    },
  ) => {
    transport.receive = (value, ready = true) => {
      events.snapshot(value, 0);
      events.connected(ready);
    };
    return { act: transport.act, send: transport.send, close: vi.fn<() => void>() };
  },
}));

test("待合せに平手の初期配置と選んだ時間、先後の抽選を表示する", async () => {
  await page.viewport(375, 548);
  const screen = await render(RoomView, { roomId: "abc" });
  transport.receive?.({
    ...waiting,
    settings: { timeControl: { mainMs: 180_000, byoyomiMs: 30_000 } },
  });
  await expect
    .element(screen.getByText("先手・後手は始めるときに抽選で決まります。"))
    .toBeVisible();
  await expect.element(screen.getByText("ルーム abc・3分＋30秒")).toBeVisible();
  await expect
    .element(screen.getByRole("status"))
    .toHaveTextContent("全員が準備完了になると、先手・後手を決めて対局が始まります");
  expect(screen.container.querySelectorAll(".shogi-board g > svg")).toHaveLength(40);
  expect(screen.container.querySelector(".bottom-card")?.textContent).toContain("ゲスト0000");
  transport.receive?.({ ...waiting, seats: [waiting.seats[0]!, null] });
  await expect.element(screen.getByRole("button", { name: "CPU を入れる" })).toBeVisible();
});

test("観戦者は先手が手前、後手は盤を回して自席が手前になる", async () => {
  const screen = await render(RoomView, { roomId: "abc" });
  const state = start();
  const moved = shogi.apply(state, {
    type: "played",
    at: Date.now(),
    seat: 1,
    action: { type: "move", from: { x: 4, y: 6 }, to: { x: 4, y: 5 }, promote: false },
    end: null,
  });
  const viewBox = (transform: string) =>
    screen.container
      .querySelector(`.shogi-board g[transform="${transform}"] svg`)
      ?.getAttribute("viewBox");
  const nearCard = () => screen.container.querySelector(".bottom-card")?.textContent;
  transport.receive?.(snapshotOf(moved, null));
  await vi.waitFor(() => expect(nearCard()).toContain("0001"));
  expect(viewBox("rotate(0 4.5 5.5)")).toBe("490 0 70 74");

  transport.receive?.(snapshotOf(moved, 0));
  await vi.waitFor(() => expect(nearCard()).toContain("0000"));
  expect(viewBox("rotate(0 1.5 7.5)")).toBe("140 0 70 74");
  expect(viewBox("rotate(180 4.5 3.5)")).toBe("490 0 70 74");
});

test("自分の手番だけ駒の選択、着手、投了ができる", async () => {
  await page.viewport(390, 664);
  transport.act.mockClear();
  transport.send.mockClear();
  const screen = await render(RoomView, { roomId: "abc" });
  const state = start();
  const pawn = screen.getByRole("button", { name: "E7 先手の歩" });
  const resign = screen.getByRole("button", { name: "投了", exact: true });
  const status = screen.getByRole("status");
  transport.receive?.(snapshotOf(state, 0));
  await expect.element(screen.getByRole("heading", { name: "ルーム" })).toBeVisible();
  await expect.element(pawn).toBeDisabled();
  await expect.element(resign).not.toBeInTheDocument();

  transport.receive?.(snapshotOf(state));
  await expect.element(status).toHaveTextContent("自分の番です");
  await pawn.click();
  await expect.element(status).toHaveTextContent("自分の番です。歩の動ける先を出しています");
  expect(screen.container.querySelector(".shogi-board circle")).not.toBeNull();
  await pawn.click();
  expect(screen.container.querySelector(".shogi-board circle")).toBeNull();
  await pawn.click();
  const action = {
    type: "move",
    from: { x: 4, y: 6 },
    to: { x: 4, y: 5 },
    promote: false,
  } as const;
  await screen.getByRole("button", { name: "E6", exact: true }).click();
  expect(transport.act).toHaveBeenCalledExactlyOnceWith(action);
  await resign.click();
  await screen.getByRole("button", { name: "投了する" }).click();
  expect(transport.send).toHaveBeenCalledExactlyOnceWith({ type: "resign" });

  transport.receive?.(
    snapshotOf(
      shogi.apply(state, { type: "played", at: Date.now(), seat: 1, action, end: null }),
      0,
    ),
  );
  const last = await vi.waitFor(() => {
    const mark = screen.container.querySelector(".shogi-board .last-move");
    expect(mark).not.toBeNull();
    return mark;
  });
  expect(last?.getAttribute("x")).toBe("4");
  expect(last?.getAttribute("y")).toBe("3");
});

test.each([
  [3, true, "成る"],
  [3, false, "成らない"],
  [1, true, null],
] as const)("歩を %i 段目から進めるときの成りを選ぶ（%s）", async (y, promote, button) => {
  transport.act.mockClear();
  const screen = await render(RoomView, { roomId: "abc" });
  const state = start();
  const board = state.board.map((row) => [...row]);
  board[y]![3] = board[6]![3]!;
  board[6]![3] = null;
  board[y - 1]![3] = null;
  transport.receive?.(snapshotOf({ ...state, board }));
  await screen.getByRole("button", { name: `D${y + 1} 先手の歩` }).click();
  await screen.getByRole("button", { name: `D${y}`, exact: true }).click();
  const dialog = screen.getByRole("dialog", { name: "成りますか？" });
  expect(transport.act).toHaveBeenCalledTimes(button ? 0 : 1);
  if (button) await dialog.getByRole("button", { name: button, exact: true }).click();
  await expect.element(dialog).not.toBeInTheDocument();
  expect(transport.act).toHaveBeenCalledExactlyOnceWith({
    type: "move",
    from: { x: 3, y },
    to: { x: 3, y: y - 1 },
    promote,
  });
});

test("手前の駒台から持ち駒を選んで打つ", async () => {
  transport.act.mockClear();
  const screen = await render(RoomView, { roomId: "abc" });
  const state = start();
  transport.receive?.(
    snapshotOf({
      ...state,
      hands: {
        south: { ...state.hands.south, silver: 1 },
        north: { ...state.hands.north, bishop: 1 },
      },
    }),
  );
  await expect.element(screen.getByRole("button", { name: "角 1枚" })).toBeDisabled();
  await screen.getByRole("button", { name: "銀 1枚" }).click();
  await expect
    .element(screen.getByRole("status"))
    .toHaveTextContent("自分の番です。銀の動ける先を出しています");
  await screen.getByRole("button", { name: "E5", exact: true }).click();
  expect(transport.act).toHaveBeenCalledExactlyOnceWith({
    type: "drop",
    piece: "silver",
    to: { x: 4, y: 4 },
  });
});

test("終局の文と負けた側の印を表示する", async () => {
  const screen = await render(RoomView, { roomId: "abc" });
  const finished = shogi.apply(start(), {
    type: "forfeited",
    at: Date.now(),
    seat: 1,
    reason: "resigned",
  });
  transport.receive?.(snapshotOf(finished));
  const dialog = screen.getByRole("dialog", { name: "対局終了" });
  await expect.element(dialog.getByText("投了しました。ゲスト0000さんの勝ちです。")).toBeVisible();
  await expect.element(dialog.getByText("投了", { exact: true })).toBeVisible();
  await expect.element(dialog.getByText("先", { exact: true })).toBeVisible();
  await expect.element(dialog.getByText("後", { exact: true })).toBeVisible();
  expect(screen.container.querySelector(".bottom-card")?.textContent).toContain("投了");
});

test("結果を出している間に保存が済むと、共有に棋譜の URL が出る", async () => {
  const screen = await render(RoomView, { roomId: "abc" });
  const finished = shogi.apply(start(), {
    type: "forfeited",
    at: Date.now(),
    seat: 1,
    reason: "resigned",
  });
  const ended = snapshotOf(finished);
  const lastMatch = {
    publicId: null,
    outcome: ended.outcome!,
    players: ended.seats.flatMap((seat) => (seat === null ? [] : [seat])),
    yourSeat: 1,
  };
  transport.receive?.({ ...ended, lastMatch });
  await expect.element(screen.getByRole("dialog", { name: "対局終了" })).toBeVisible();
  transport.receive?.({
    ...waiting,
    yourSeat: 1,
    lastMatch: { ...lastMatch, publicId: "k3m9x2p7qa" },
  });
  await screen.getByRole("button", { name: "共有", exact: true }).first().click();
  const sheet = screen.getByRole("dialog", { name: "共有" });
  await expect.element(sheet.getByText(location.origin + "/matches/k3m9x2p7qa")).toBeVisible();
  await expect.element(screen.getByRole("dialog", { name: "対局終了" })).toBeVisible();
});

test("王手は玉の升と状態の帯に出し、駒の選択中は行き先の文を優先する", async () => {
  await page.viewport(390, 664);
  const screen = await render(RoomView, { roomId: "abc" });
  const state = inCheck();
  transport.receive?.(snapshotOf(state));
  const status = screen.getByRole("status");
  await expect.element(status).toHaveTextContent("王手されています。自分の番です");
  await expect.element(screen.getByText("先", { exact: true })).toBeVisible();
  await expect.element(screen.getByText("後", { exact: true })).toBeVisible();
  expect(screen.container.querySelector(".bottom-card .direction")?.textContent).toBe("先");
  expect(screen.container.querySelector(".top-card .direction")?.textContent).toBe("後");
  const check = () => screen.container.querySelector(".shogi-board rect.check");
  expect(Number(check()?.getAttribute("x"))).toBeCloseTo(4.04);
  expect(Number(check()?.getAttribute("y"))).toBeCloseTo(8.04);
  const king = screen.getByRole("button", { name: "E9 先手の玉" });
  await expect.element(screen.getByRole("button", { name: "A1 後手の香" })).toBeVisible();
  expect(
    screen.container
      .querySelector('.shogi-board g[transform="rotate(0 4.5 8.5)"] svg')
      ?.getAttribute("viewBox"),
  ).toBe("0 74 70 74");
  await king.click();
  await expect.element(status).toHaveTextContent("自分の番です。玉の動ける先を出しています");
  transport.receive?.(snapshotOf(state, null));
  await expect.element(king).toBeDisabled();
  expect(Number(check()?.getAttribute("y"))).toBeCloseTo(8.04);
  transport.receive?.(snapshotOf(state, 0));
  await vi.waitFor(() => expect(Number(check()?.getAttribute("y"))).toBeCloseTo(0.04));
});

test("手番にかかわらず持将棋を提案・取消・同意でき、提案者の札に印を出す", async () => {
  const screen = await render(RoomView, { roomId: "abc" });
  const state = enteringKing();
  transport.act.mockClear();
  transport.receive?.(snapshotOf(state, 0));
  await screen.getByRole("button", { name: "持将棋を提案" }).click();
  await expect
    .element(screen.getByRole("button", { name: "投了", exact: true }))
    .not.toBeInTheDocument();

  transport.receive?.(snapshotOf({ ...state, drawProposals: ["north"] }, 0));
  await expect.element(screen.getByText("持将棋を提案", { exact: true })).toBeVisible();
  expect(screen.container.querySelector(".bottom-card .note")?.textContent).toBe("持将棋を提案");
  await screen.getByRole("button", { name: "提案を取り消す" }).click();

  transport.receive?.(snapshotOf({ ...state, drawProposals: ["south"] }, 0));
  await screen.getByRole("button", { name: "持将棋に同意" }).click();
  expect(screen.container.querySelector(".top-card .note")?.textContent).toBe("持将棋を提案");
  expect(transport.act.mock.calls).toEqual([
    [{ type: "draw", proposed: true }],
    [{ type: "draw", proposed: false }],
    [{ type: "draw", proposed: true }],
  ]);
});

test("入玉宣言の確認に条件と現在の数を出し、宣言か取消を選べる", async () => {
  const screen = await render(RoomView, { roomId: "abc" });
  const entering = enteringKing();
  transport.act.mockClear();
  transport.receive?.(snapshotOf(entering));
  const declare = screen.getByRole("button", { name: "入玉宣言" });
  const dialog = screen.getByRole("dialog", { name: "入玉を宣言しますか？" });
  await declare.click();
  await expect.element(dialog.getByText("敵陣の駒 0 枚、点数 0 点")).toBeVisible();
  await expect
    .element(dialog.getByText(/31\s*点以上なら勝ち、24〜30\s*点なら引き分け/))
    .toBeVisible();
  await dialog.getByRole("button", { name: "やめる" }).click();
  expect(transport.act).not.toHaveBeenCalled();
  await declare.click();
  await dialog.getByRole("button", { name: "宣言する" }).click();
  expect(transport.act).toHaveBeenCalledExactlyOnceWith({ type: "declare" });
  await expect.element(dialog).not.toBeInTheDocument();
});

test("通常の局面と観戦中は裁定のボタンを隠し、再接続中は無効にする", async () => {
  const screen = await render(RoomView, { roomId: "abc" });
  const draw = screen.getByRole("button", { name: "持将棋を提案" });
  const declare = screen.getByRole("button", { name: "入玉宣言" });
  transport.receive?.(snapshotOf(start()));
  await expect.element(screen.getByRole("status")).toHaveTextContent("自分の番です");
  await expect.element(draw).not.toBeInTheDocument();
  await expect.element(declare).not.toBeInTheDocument();
  transport.receive?.(snapshotOf(enteringKing()), false);
  await expect.element(draw).toBeDisabled();
  await expect.element(declare).toBeDisabled();
  transport.receive?.(snapshotOf(enteringKing(), null));
  await expect.element(draw).not.toBeInTheDocument();
  await expect.element(declare).not.toBeInTheDocument();
});
