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
  expect(container.querySelector("svg svg")?.getAttribute("transform")).toBe("rotate(90 1.5 2.5)");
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
  const screen = await render(HandStand, { slots, pick });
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
