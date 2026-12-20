import { expect, test, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import GoBoard from "./GoBoard.svelte";

test("交点に石と星を描き、交点を中心とする範囲を押せる", async () => {
  const onSquare = vi.fn<(square: { x: number; y: number }) => void>();
  const screen = await render(GoBoard, {
    size: 15,
    stones: [{ x: 7, y: 7, color: "black" }],
    highlights: [
      { x: 7, y: 7 },
      { x: 7, y: 7 },
    ],
    lastMove: { x: 7, y: 7 },
    label: ({ x, y }) => `${String.fromCharCode(65 + x)}${y + 1}`,
    onSquare,
  });
  const board = screen.container.querySelector("[data-room-board]")!;
  expect(getComputedStyle(board).backgroundColor).toBe("rgb(231, 196, 140)");
  const svg = screen.container.querySelector("svg")!;
  expect(svg.querySelectorAll(".line")).toHaveLength(15);
  expect(getComputedStyle(svg.querySelector(".line")!).stroke).toBe("rgb(114, 80, 46)");
  expect(
    [...svg.querySelectorAll(".star")].map((star) => [
      star.getAttribute("cx"),
      star.getAttribute("cy"),
    ]),
  ).toEqual(["3", "7", "11"].flatMap((x) => ["3", "7", "11"].map((y) => [x, y])));
  expect(svg.querySelectorAll(".highlight")).toHaveLength(1);
  const ring = svg.querySelector(".highlight")!;
  expect(getComputedStyle(ring).stroke).toBe("rgb(255, 211, 77)");
  const { x, y, width, height } = ring.getBoundingClientRect();
  await expect.element(screen.getByRole("button")).toHaveLength(225);
  const square = screen.getByRole("button", { name: "H8", exact: true });
  const rect = square.element().getBoundingClientRect();
  expect(rect.x + rect.width / 2).toBeCloseTo(x + width / 2, 0);
  expect(rect.y + rect.height / 2).toBeCloseTo(y + height / 2, 0);
  expect(rect.width).toBeCloseTo(board.getBoundingClientRect().width / 15.4, 0);
  expect(rect.height).toBeCloseTo(rect.width, 0);
  await square.click();
  expect(onSquare).toHaveBeenCalledExactlyOnceWith({ x: 7, y: 7 });
  expect(getComputedStyle(square.element()).outlineStyle).toBe("none");
});
