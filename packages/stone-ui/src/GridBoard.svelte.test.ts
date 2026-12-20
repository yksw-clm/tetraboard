import { expect, test } from "vitest";
import { render } from "vitest-browser-svelte";
import GridBoard from "./GridBoard.svelte";

test("指定した本数の線と交点の石を描く", async () => {
  const screen = await render(GridBoard, {
    size: 9,
    stones: [
      { x: 0, y: 0, color: "black" },
      { x: 8, y: 8, color: "white" },
    ],
  });

  const board = screen.container.querySelector(".grid-board");
  expect(board?.querySelectorAll(":scope > g > path")).toHaveLength(9);
  expect(board?.querySelector("path:last-of-type")?.getAttribute("d")).toBe("M8 0v8M0 8h8");
  expect(board?.querySelectorAll(".stone-disc")).toHaveLength(2);
  await expect.element(screen.getByRole("button")).not.toBeInTheDocument();
});
