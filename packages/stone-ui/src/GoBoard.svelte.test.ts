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
  expect(screen.container.querySelector("[data-room-board]")?.getAttribute("style")).toMatch(
    /^--grid-inset: [\d.]+%;$/,
  );
  expect(screen.container.querySelectorAll(".stone-disc")).toHaveLength(1);
  expect(screen.container.querySelectorAll(".highlight")).toHaveLength(1);
  await expect.element(screen.getByRole("group", { name: "盤" })).toBeInTheDocument();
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
    'button[aria-disabled="true"][tabindex="-1"][aria-label]',
  );
  expect(disabledButtons).toHaveLength(225);
  for (const button of disabledButtons) button.click();
  expect(onSquare).toHaveBeenCalledTimes(1);

  await screen.rerender({ label: undefined });
  await expect.element(screen.getByRole("button")).not.toBeInTheDocument();
});

test("五連の最後の石に、五連の輪より外側の輪を重ねる", async () => {
  const lastMove = { x: 7, y: 7 };
  const { container } = await render(GoBoard, {
    size: 15,
    stones: [{ ...lastMove, color: "black" }],
    highlights: [lastMove],
    lastMove,
  });

  const stone = container.querySelector<SVGCircleElement>("circle.stone-disc")!;
  const highlight = container.querySelector<SVGCircleElement>("circle.highlight")!;
  const last = container.querySelector<SVGCircleElement>("circle.last")!;

  expect(getComputedStyle(last).fill).toBe("none");
  expect(last.cx.baseVal.value).toBe(stone.cx.baseVal.value);
  expect(last.cy.baseVal.value).toBe(stone.cy.baseVal.value);
  expect(last.r.baseVal.value).toBeGreaterThan(highlight.r.baseVal.value);
  expect(Math.abs(last.r.baseVal.value - stone.r.baseVal.value)).toBeLessThan(0.1);
  expect(highlight.nextElementSibling?.nextElementSibling).toBe(last);
});

test("最後の手の輪は、呼ぶ側が渡した --last-move-mark の色で描く", async () => {
  const screen = await render(GoBoard, { size: 15, lastMove: { x: 7, y: 7 } });
  screen.container.style.setProperty("--last-move-mark", "rgb(1, 2, 3)");
  const last = screen.container.querySelector<SVGCircleElement>("circle.last")!;
  expect(getComputedStyle(last).stroke).toBe("rgb(1, 2, 3)");
});

test("呼ぶ側が色を渡したときだけ、五連の輪と最後の手の輪の間にすき間を描く", async () => {
  const lastMove = { x: 7, y: 7 };
  const screen = await render(GoBoard, {
    size: 15,
    stones: [{ ...lastMove, color: "white" }],
    lastMove,
    highlights: [lastMove],
  });
  const gap = screen.container.querySelector<SVGCircleElement>("circle.last-gap")!;
  const last = screen.container.querySelector<SVGCircleElement>("circle.last")!;
  expect(gap.previousElementSibling?.classList.contains("highlight")).toBe(true);
  expect(gap.nextElementSibling).toBe(last);
  expect(gap.getAttribute("r")).toBe("0.435");
  expect(gap.getAttribute("cx")).toBe(last.getAttribute("cx"));
  expect(gap.getAttribute("cy")).toBe(last.getAttribute("cy"));
  expect(getComputedStyle(gap).stroke).toBe("none");
  screen.container.style.setProperty("--c-grid-board", "rgb(1, 2, 3)");
  screen.container.style.setProperty("--stone-last-move-gap", "var(--c-grid-board)");
  screen.container.style.setProperty("--stone-forbidden", "rgb(4, 5, 6)");
  await screen.rerender({ forbidden: [lastMove] });
  expect(getComputedStyle(gap).stroke).toBe("rgb(1, 2, 3)");
  expect(getComputedStyle(screen.container.querySelector(".go-board")!).backgroundColor).toBe(
    "rgb(1, 2, 3)",
  );
  expect(getComputedStyle(screen.container.querySelector(".forbidden")!).stroke).toBe(
    "rgb(4, 5, 6)",
  );

  await screen.rerender({ lastMove: undefined });
  expect(screen.container.querySelector(".last-gap")).toBeNull();
});
