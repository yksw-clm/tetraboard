import { expect, test, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import CellBoard from "./CellBoard.svelte";

test("石と目印を描き、押したマスの座標を渡す", async () => {
  const onSquare = vi.fn<(square: { x: number; y: number }) => void>();
  const screen = await render(CellBoard, {
    size: 8,
    stones: [
      { x: 3, y: 2, color: "black" },
      { x: 4, y: 3, color: "white" },
    ],
    marks: [{ x: 2, y: 3 }],
    lastMove: { x: 3, y: 2 },
    label: ({ x, y }) => `${String.fromCharCode(65 + x)}${y + 1}`,
    onSquare,
  });
  expect(screen.container.querySelector("[data-room-board]")?.getAttribute("style")).toMatch(
    /^--grid-inset: [\d.]+%;$/,
  );
  expect(screen.container.querySelectorAll(".stone-disc")).toHaveLength(2);
  expect(screen.container.querySelectorAll(".dot")).toHaveLength(1);
  expect(screen.container.querySelectorAll(".last")).toHaveLength(1);
  expect(screen.container.querySelectorAll(".star")).toHaveLength(4);
  await expect.element(screen.getByRole("group", { name: "盤" })).toBeInTheDocument();
  await expect.element(screen.getByRole("button")).toHaveLength(64);
  await screen.getByRole("button", { name: "D3", exact: true }).click();
  expect(onSquare).toHaveBeenCalledExactlyOnceWith({ x: 3, y: 2 });
  const pressed = screen.getByRole("button", { name: "D3", exact: true }).element() as HTMLElement;
  pressed.focus();
  await screen.rerender({ onSquare: undefined });
  // 置いて番が移っても、押したマスからフォーカスが外れない。
  expect(document.activeElement).toBe(pressed);
  await expect.element(screen.getByRole("button")).toHaveLength(64);
  const disabledButtons = screen.container.querySelectorAll<HTMLButtonElement>(
    'button[aria-disabled="true"][tabindex="-1"][aria-label]',
  );
  expect(disabledButtons).toHaveLength(64);
  for (const button of disabledButtons) button.click();
  expect(onSquare).toHaveBeenCalledTimes(1);

  await screen.rerender({ label: undefined });
  await expect.element(screen.getByRole("button")).not.toBeInTheDocument();
});

test("直前の手の点は、呼ぶ側が渡した --last-move-mark の色で描く", async () => {
  const screen = await render(CellBoard, { size: 8, lastMove: { x: 3, y: 2 } });
  screen.container.style.setProperty("--last-move-mark", "rgb(1, 2, 3)");
  const last = screen.container.querySelector<SVGCircleElement>("circle.last")!;
  expect(getComputedStyle(last).fill).toBe("rgb(1, 2, 3)");
});

test("外側から盤の色と置ける所の点の色を渡せる", async () => {
  const { container } = await render(CellBoard, { size: 8, marks: [{ x: 2, y: 3 }] });
  container.style.setProperty("--c-felt", "rgb(1, 2, 3)");
  container.style.setProperty("--stone-dot", "rgb(255 255 255 / 80%)");
  expect(getComputedStyle(container.querySelector(".stone-board")!).backgroundColor).toBe(
    "rgb(1, 2, 3)",
  );
  expect(getComputedStyle(container.querySelector(".dot")!).fill).toBe("rgba(255, 255, 255, 0.8)");
});
