import { expect, test } from "vitest";
import { render } from "vitest-browser-svelte";
import CellBoard from "./CellBoard.svelte";
import GoBoard from "./GoBoard.svelte";
import GridBoard from "./GridBoard.svelte";

const props = { size: 8, stones: [{ x: 2, y: 3, color: "red" }] } as const;

test("同じ色の石でも盤ごとに別のグラデーションを使う", async () => {
  const boards = [
    await render(CellBoard, props),
    await render(GoBoard, props),
    await render(GridBoard, props),
  ];
  const ids = boards.map(({ container }) => {
    const gradient = container.querySelector('defs radialGradient[id$="-red"]')!;
    const disc = container.querySelector<SVGCircleElement>(".stone-disc")!;
    expect(disc.style.fill).toBe(`url("#${gradient.id}")`);
    return gradient.id;
  });
  expect(new Set(ids).size).toBe(boards.length);
});

test("盤の外側で石の縁の色を差し替えられる", async () => {
  const { container } = await render(CellBoard, props);
  const disc = container.querySelector(".stone-disc")!;
  expect(getComputedStyle(disc).stroke).toBe("rgb(168, 50, 42)");
  container.style.setProperty("--c-stone-red-edge", "rgb(1, 2, 3)");
  expect(getComputedStyle(disc).stroke).toBe("rgb(1, 2, 3)");
});
