import type { RoomSnapshot } from "@tetraboard/realtime-api";
import { expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import RoomView from "#lib/room/RoomView.svelte";
import { enteringKing, snapshotOf, start } from "./test-fixtures";
// oxlint-disable-next-line import/no-unassigned-import -- 実際のルームと同じトークンを使う。
import "@tetraboard/ui/tokens.css";

const transport = vi.hoisted(() => ({
  receive: undefined as ((snapshot: RoomSnapshot) => void) | undefined,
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
    return { close: vi.fn<() => void>() };
  },
}));

const fullHand = { pawn: 10, lance: 1, knight: 1, silver: 1, gold: 1, bishop: 1, rook: 1 };
const fullOrder = ["歩 10枚", "香 1枚", "桂 1枚", "銀 1枚", "金 1枚", "角 1枚", "飛車 1枚"];

test.each([
  [375, 548],
  [1280, 800],
])("%ix%i で裁定と投了のボタンを出しても帯が画面に収まる", async (width, height) => {
  await page.viewport(width, height);
  const screen = await render(RoomView, { roomId: "abc" });
  const state = enteringKing();
  transport.receive?.(snapshotOf({ ...state, drawProposals: ["south"] }));
  await screen.getByRole("button", { name: "H8 先手の飛車" }).click();
  const status = screen.getByRole("status");
  await expect.element(status).toHaveTextContent("あなたの番です。飛車の動ける先を出しています");
  const bar = status.element().parentElement!.getBoundingClientRect();
  const buttons = ["提案を取り消す", "入玉宣言", "投了"].map((name) =>
    screen.getByRole("button", { name, exact: true }).element().getBoundingClientRect(),
  );
  expect(bar.bottom).toBeLessThanOrEqual(height);
  expect(
    screen.container.querySelector(".bottom-card")!.getBoundingClientRect().bottom,
  ).toBeLessThanOrEqual(bar.top);
  for (const [index, button] of buttons.entries()) {
    expect(button.left).toBeGreaterThanOrEqual(buttons[index - 1]?.right ?? bar.left);
    expect(button.right).toBeLessThanOrEqual(bar.right);
    expect(button.top).toBeGreaterThanOrEqual(bar.top);
    expect(button.bottom).toBeLessThanOrEqual(bar.bottom);
  }
  const range = document.createRange();
  range.selectNodeContents(status.element());
  const lines = [...range.getClientRects()];
  expect(new Set(lines.map(({ top }) => top)).size).toBeLessThanOrEqual(2);
  for (const line of lines) {
    expect(line.top).toBeGreaterThanOrEqual(bar.top);
    expect(line.bottom).toBeLessThanOrEqual(bar.bottom);
  }
  expect(document.documentElement.scrollHeight).toBe(height);
});

test.each([
  [1024, 768, 397, 37],
  [1280, 800, 424, 40],
  [390, 664, 377, 35],
  [375, 548, 279, 26],
])(
  "%ix%i で盤を %ipx、駒を約 %ipx にし、札と駒台を縦に積む",
  async (width, height, size, pieceSize) => {
    await page.viewport(width, height);
    const screen = await render(RoomView, { roomId: "abc" });
    const state = start();
    transport.receive?.(
      snapshotOf({
        ...state,
        hands: { south: fullHand, north: fullHand },
      }),
    );
    await expect.element(screen.getByRole("button", { name: "歩 10枚" }).first()).toBeVisible();
    const rect = (selector: string) =>
      screen.container.querySelector(selector)!.getBoundingClientRect();
    const board = rect("[data-room-board]");
    const [topCard, topStand, bottomStand, bottomCard, status] = [
      ".top-card",
      ".top-stand",
      ".bottom-stand",
      ".bottom-card",
      ".status",
    ].map(rect);
    const desktop = width >= 1024;
    const gap = desktop ? 8 : 4;
    const length = desktop ? (board.width * 7) / 9.44 + 14 : board.width;
    const expectedPiece = (board.width * 0.88) / 9.44;
    expect(board.width).toBe(size);
    expect(board.height).toBe(size);
    const stack = [topCard!, topStand!, board, bottomStand!, bottomCard!];
    for (const [index, row] of stack.slice(1).entries()) {
      expect(row.top - stack[index]!.bottom).toBeCloseTo(gap, 1);
    }
    expect(topCard!.left).toBe(board.left);
    expect(topStand!.left).toBe(board.left);
    expect(bottomStand!.right).toBe(board.right);
    expect(bottomCard!.right).toBe(board.right);
    const cardWidth = desktop ? (width === 1024 ? 184 : 218) : board.width;
    expect(topCard!.width).toBe(cardWidth);
    expect(bottomCard!.width).toBe(cardWidth);
    expect(status!.top).toBeGreaterThanOrEqual(bottomCard!.bottom);
    expect(status!.top).toBeCloseTo(
      desktop ? bottomCard!.bottom + gap : height - status!.height,
      1,
    );
    expect(status!.bottom).toBeLessThanOrEqual(height);
    expect(document.documentElement.scrollHeight).toBe(height);
    expect(document.documentElement.scrollWidth).toBe(width);

    function checkStand(position: "top" | "bottom", expectedOrder: readonly string[]) {
      const stand = rect(`.${position}-stand`);
      expect(stand.width).toBeCloseTo(length, 1);
      expect(stand.height).toBeCloseTo(expectedPiece + 6, 1);
      const buttons = [...screen.container.querySelectorAll(`.${position}-stand button`)];
      expect(buttons.map((button) => button.getAttribute("aria-label"))).toEqual(expectedOrder);
      const pieces = buttons.map((button) => {
        const piece = button.getBoundingClientRect();
        const count = button.querySelector("span")!.getBoundingClientRect();
        expect(Math.round(piece.width)).toBe(pieceSize);
        expect(piece.width).toBeCloseTo(expectedPiece, 1);
        expect(piece.height).toBeCloseTo(expectedPiece, 1);
        expect(piece.left).toBeGreaterThanOrEqual(stand.left);
        expect(piece.right).toBeLessThanOrEqual(stand.right);
        expect(count.left).toBeGreaterThanOrEqual(piece.left);
        expect(count.top).toBeGreaterThanOrEqual(piece.top);
        expect(count.right).toBe(piece.right);
        expect(count.bottom).toBe(piece.bottom);
        const angle = position === "top" ? 180 : 0;
        expect(button.querySelector("svg g")?.getAttribute("transform")).toBe(
          `rotate(${angle} 0.5 0.5)`,
        );
        return piece;
      });
      for (const [index, piece] of pieces.slice(1).entries()) {
        const previous = pieces[index]!;
        const space =
          position === "top" ? previous.left - piece.right : piece.left - previous.right;
        expect(space).toBeCloseTo(2, 1);
      }
      const inset =
        position === "top" ? stand.right - pieces[0]!.right : pieces[0]!.left - stand.left;
      expect(inset).toBeCloseTo(7, 1);
    }

    checkStand("bottom", fullOrder);
    checkStand("top", fullOrder);
    transport.receive?.(
      snapshotOf({
        ...state,
        hands: {
          south: { ...state.hands.south, pawn: 2, silver: 1 },
          north: { ...state.hands.north, bishop: 1 },
        },
      }),
    );
    await expect.element(screen.getByRole("button", { name: "歩 2枚" })).toBeVisible();
    checkStand("bottom", ["歩 2枚", "銀 1枚"]);
    checkStand("top", ["角 1枚"]);
  },
);
