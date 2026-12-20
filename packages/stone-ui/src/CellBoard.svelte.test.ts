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
  expect(screen.container.querySelectorAll(".stone-disc")).toHaveLength(2);
  expect(screen.container.querySelectorAll(".dot")).toHaveLength(1);
  expect(screen.container.querySelectorAll(".last")).toHaveLength(1);
  expect(screen.container.querySelectorAll(".star")).toHaveLength(4);
  await expect.element(screen.getByRole("button")).toHaveLength(64);
  await screen.getByRole("button", { name: "D3", exact: true }).click();
  expect(onSquare).toHaveBeenCalledExactlyOnceWith({ x: 3, y: 2 });
  await screen.rerender({ onSquare: undefined });
  await expect.element(screen.getByRole("button")).toHaveLength(64);
  const disabledButtons = screen.container.querySelectorAll<HTMLButtonElement>(
    "button[disabled][aria-label]",
  );
  expect(disabledButtons).toHaveLength(64);
  await expect.element(screen.getByRole("button", { name: "D3", exact: true })).toBeDisabled();
  const onClick = vi.fn<() => void>();
  screen.container.addEventListener("click", onClick);
  for (const button of disabledButtons) button.click();
  expect(onClick).not.toHaveBeenCalled();
  expect(onSquare).toHaveBeenCalledTimes(1);

  await screen.rerender({ label: undefined });
  await expect.element(screen.getByRole("button")).not.toBeInTheDocument();
});
