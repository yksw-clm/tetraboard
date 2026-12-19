import { expect, test } from "vitest";
import { render } from "vitest-browser-svelte";
import Board from "./Board.svelte";
import HandStand from "./HandStand.svelte";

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
