import { expect, test, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import GoBoard from "./GoBoard.svelte";

test("石と五連の輪、最後の手の印を描き、交点の座標を渡す", async () => {
  const onSquare = vi.fn<(square: { x: number; y: number }) => void>();
  const screen = await render(GoBoard, {
    size: 15,
    stones: [{ x: 7, y: 7, color: "black" }],
    highlights: [
      { x: 7, y: 7 },
      { x: 7, y: 7 },
    ],
    lastMove: { x: 7, y: 7 },
    forbidden: [{ x: 5, y: 5 }],
    label: ({ x, y }) => `${String.fromCharCode(65 + x)}${y + 1}`,
    onSquare,
  });
  expect(screen.container.querySelectorAll(".stone-disc")).toHaveLength(1);
  expect(screen.container.querySelectorAll(".highlight")).toHaveLength(1);
  expect(screen.container.querySelectorAll(".last")).toHaveLength(1);
  await expect.element(screen.getByRole("button")).toHaveLength(225);
  await screen.getByRole("button", { name: "H8", exact: true }).click();
  expect(onSquare).toHaveBeenCalledExactlyOnceWith({ x: 7, y: 7 });

  expect(screen.container.querySelectorAll("path.forbidden")).toHaveLength(1);
  expect(screen.container.querySelector("path.forbidden")?.getAttribute("d")).toMatch(
    /^M4\.83 4\.83/,
  );

  await screen.rerender({ onSquare: undefined, forbidden: [] });
  expect(screen.container.querySelectorAll("path.forbidden")).toHaveLength(0);
  await expect.element(screen.getByRole("button")).toHaveLength(225);
  const disabledButtons = screen.container.querySelectorAll<HTMLButtonElement>(
    "button[disabled][aria-label]",
  );
  expect(disabledButtons).toHaveLength(225);
  await expect.element(screen.getByRole("button", { name: "H8", exact: true })).toBeDisabled();
  const onClick = vi.fn<() => void>();
  screen.container.addEventListener("click", onClick);
  for (const button of disabledButtons) button.click();
  expect(onClick).not.toHaveBeenCalled();
  expect(onSquare).toHaveBeenCalledTimes(1);

  await screen.rerender({ label: undefined });
  await expect.element(screen.getByRole("button")).not.toBeInTheDocument();
});
