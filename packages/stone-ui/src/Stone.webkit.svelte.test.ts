import { expect, test } from "vitest";
import { render } from "vitest-browser-svelte";
import CellBoard from "./CellBoard.svelte";

test("赤石の明るい所、地、暗い所に CSS 変数の色を使う", async () => {
  const { container } = await render(CellBoard, {
    size: 8,
    stones: [{ x: 2, y: 3, color: "red" }],
  });
  const stops = container.querySelectorAll('radialGradient[id$="-red"] stop');
  expect([...stops].map((stop) => getComputedStyle(stop).stopColor)).toEqual([
    "rgb(242, 134, 124)",
    "rgb(226, 82, 72)",
    "rgb(187, 58, 48)",
  ]);
  container.style.setProperty("--c-stone-red-hi", "rgb(1, 2, 3)");
  expect(getComputedStyle(stops[0]!).stopColor).toBe("rgb(1, 2, 3)");
});

test("石の背面に少し下へずらした影を描く", async () => {
  const { container } = await render(CellBoard, {
    size: 8,
    stones: [{ x: 2, y: 3, color: "red" }],
  });
  const shadow = container.querySelector(".stone-shadow")!;
  const disc = container.querySelector(".stone-disc")!;
  expect(shadow.nextElementSibling).toBe(disc);
  expect(shadow.getBoundingClientRect().top).toBeGreaterThan(disc.getBoundingClientRect().top);
});
