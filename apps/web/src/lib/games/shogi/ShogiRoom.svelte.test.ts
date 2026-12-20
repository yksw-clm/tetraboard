import type { RoomSnapshot } from "@tetraboard/realtime-api";
import { shogi } from "@tetraboard/shogi";
import { expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import RoomView from "#lib/room/RoomView.svelte";
import { snapshotOf, start, waiting } from "./test-fixtures";
// oxlint-disable-next-line import/no-unassigned-import -- 実際のルームと同じトークンを使う。
import "@tetraboard/ui/tokens.css";

const transport = vi.hoisted(() => ({
  receive: undefined as ((snapshot: RoomSnapshot) => void) | undefined,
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
    transport.receive = (value) => {
      events.snapshot(value, 0);
      events.connected(true);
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
    .toHaveTextContent("ホストが始めると、先手・後手を決めて対局が始まります");
  expect(screen.container.querySelectorAll(".shogi-board g > svg")).toHaveLength(40);
  expect(screen.container.querySelector(".bottom-card")?.textContent).toContain("ゲスト0000");
  await expect
    .element(screen.getByRole("button", { name: "CPU を入れる" }))
    .not.toBeInTheDocument();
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
  const pawn = screen.getByRole("button", { name: "E7 歩" });
  const resign = screen.getByRole("button", { name: "投了", exact: true });
  const status = screen.getByRole("status");
  transport.receive?.(snapshotOf(state, 0));
  await expect.element(screen.getByRole("heading", { name: "ルーム" })).toBeVisible();
  await expect.element(pawn).not.toBeInTheDocument();
  await expect.element(resign).not.toBeInTheDocument();

  transport.receive?.(snapshotOf(state));
  await expect.element(status).toHaveTextContent("あなたの番です");
  await pawn.click();
  await expect.element(status).toHaveTextContent("あなたの番です。歩の動ける先を出しています");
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
  await screen.getByRole("button", { name: `D${y + 1} 歩` }).click();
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
    .toHaveTextContent("あなたの番です。銀の動ける先を出しています");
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
  await expect.element(dialog.getByText("投了しました。")).toBeVisible();
  await expect.element(dialog.getByText("投了", { exact: true })).toBeVisible();
  expect(screen.container.querySelector(".bottom-card")?.textContent).toContain("投了");
});
