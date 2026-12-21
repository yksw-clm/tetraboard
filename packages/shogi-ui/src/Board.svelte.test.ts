import { expect, test, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import Board from "./Board.svelte";
import HandStand from "./HandStand.svelte";

test("木目と駒を SVG で描き、マスの操作を座標で届ける", async () => {
  const square = vi.fn<(value: { x: number; y: number }) => void>();
  const screen = await render(Board, {
    pieces: [{ x: 1, y: 2, kind: "rook", angle: 90, promoted: true }],
    onSquare: square,
  });
  const { container } = screen;
  expect(container.querySelectorAll("image")).toHaveLength(2);
  expect(container.querySelector("svg svg")?.getAttribute("viewBox")).toBe("70 74 70 74");
  expect(container.querySelector("img")).toBeNull();
  await screen.getByRole("button", { name: "2, 3", exact: true }).click();
  expect(square).toHaveBeenCalledWith({ x: 1, y: 2 });
});

test("手番が移っても押したマスにフォーカスを残す", async () => {
  const onSquare = vi.fn<(square: { x: number; y: number }) => void>();
  const screen = await render(Board, { label: () => "空き", onSquare });
  const square = screen.getByRole("button", { name: "空き" }).first();
  await square.click();
  const pressed = square.element() as HTMLButtonElement;
  pressed.focus();
  await screen.rerender({ onSquare: undefined });
  expect(document.activeElement).toBe(pressed);
  pressed.click();
  expect(onSquare).toHaveBeenCalledTimes(1);
});

test("ラベルも操作もなければマスを描かない", async () => {
  const screen = await render(Board);
  await expect.element(screen.getByRole("group", { name: "盤" })).not.toBeInTheDocument();
  await expect.element(screen.getByRole("button")).not.toBeInTheDocument();
});
test("持っている種類だけを、渡された順に詰めて並べる", async () => {
  const slots = [
    { kind: "pawn", name: "歩", count: 0 },
    { kind: "silver", name: "銀", count: 0 },
    { kind: "gold", name: "金", count: 0 },
    { kind: "rook", name: "飛車", count: 2 },
  ];
  const pick = vi.fn<(kind: string) => void>();
  // 駒台は渡された箱いっぱいに描くので、PC の上の駒台と同じ大きさの箱に入れる。
  const screen = await render(HandStand, { slots, pick });
  screen.container.style.width = "240px";
  screen.container.style.height = "62px";
  const order = () =>
    [...screen.container.querySelectorAll("button")]
      .toSorted((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left)
      .map((button) => button.getAttribute("aria-label"));
  expect(order()).toEqual(["飛車 2枚"]);
  await screen.rerender({
    slots: slots.map((slot) => (slot.kind === "silver" ? { ...slot, count: 1 } : slot)),
    pick,
  });
  expect(order()).toEqual(["銀 1枚", "飛車 2枚"]);
  await screen.getByRole("button", { name: "飛車 2枚" }).click();
  expect(pick).toHaveBeenCalledWith("rook");
});
test.each([
  [240, 62, "row", 56],
  [62, 240, "column", 56],
  [180, 32, "row", 26],
])(
  "駒台は渡された箱（%ix%i）の向きと短い辺から、並べ方と駒の大きさを決める",
  async (width, height, direction, size) => {
    const target = document.createElement("div");
    target.style.width = `${width}px`;
    target.style.height = `${height}px`;
    document.body.append(target);
    try {
      const { container } = await render(HandStand, {
        slots: [{ kind: "pawn", name: "歩", count: 1 }],
      });
      container.style.height = "100%";
      target.append(container);
      const stand = target.querySelector(".stand")!;
      expect(getComputedStyle(stand).flexDirection).toBe(direction);
      expect(stand.querySelector("button")!.getBoundingClientRect().width).toBe(size);
    } finally {
      target.remove();
    }
  },
);
