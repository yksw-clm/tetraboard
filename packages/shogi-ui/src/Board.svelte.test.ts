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
test("0 枚の駒を描かず、持ち駒が増えてもほかの駒の位置を保つ", async () => {
  const slots = [
    { kind: "rook", name: "飛車", count: 0 },
    { kind: "gold", name: "金", count: 0 },
    { kind: "silver", name: "銀", count: 0 },
    { kind: "pawn", name: "歩", count: 2 },
  ];
  const pick = vi.fn<(kind: string) => void>();
  // 駒台は渡された箱いっぱいに描くので、PC の上の駒台と同じ大きさの箱に入れる。
  const screen = await render(HandStand, { slots, pick });
  screen.container.style.width = "240px";
  screen.container.style.height = "62px";
  expect(screen.container.querySelectorAll("svg image")).toHaveLength(1);
  const pawn = screen.getByRole("button", { name: "歩 2枚" });
  const initial = pawn.element().getBoundingClientRect().toJSON();
  await screen.rerender({
    slots: slots.map((slot) => (slot.kind === "gold" ? { ...slot, count: 1 } : slot)),
    pick,
  });
  expect(screen.container.querySelectorAll("svg image")).toHaveLength(2);
  expect(pawn.element().getBoundingClientRect().toJSON()).toEqual(initial);
  await pawn.click();
  expect(pick).toHaveBeenCalledWith("pawn");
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

// 駒の画像（横 560、縦 296）は回すと外接矩形の縦横が入れ替わる。描いた結果で向きを確かめ、
// Safari（WebKit）が無視する書き方（入れ子の svg の transform）に戻らないようにする。
const imageBox = (container: HTMLElement) => {
  const { width, height } = container
    .querySelector("image:not([preserveAspectRatio])")!
    .getBoundingClientRect();
  return { wide: width > height, tall: height > width };
};
test.each([
  [0, { wide: true, tall: false }],
  [90, { wide: false, tall: true }],
])("盤の駒を %i 度回して描く", async (angle, expected) => {
  const { container } = await render(Board, { pieces: [{ x: 4, y: 4, kind: "pawn", angle }] });
  expect(imageBox(container)).toEqual(expected);
});
test.each([
  [0, { wide: true, tall: false }],
  [90, { wide: false, tall: true }],
])("駒台の駒を %i 度回して描く", async (angle, expected) => {
  const screen = await render(HandStand, {
    slots: [{ kind: "pawn", name: "歩", count: 1 }],
    angle,
  });
  screen.container.style.width = "240px";
  screen.container.style.height = "62px";
  expect(imageBox(screen.container)).toEqual(expected);
});
