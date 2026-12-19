import { expect, test } from "vitest";
import { render } from "vitest-browser-svelte";
import HandStand from "./HandStand.svelte";

// 駒台の駒の大きさは、コンテナクエリの単位（cqmin、cqmax）で決まる（ADR 0018、0020）。
// ブラウザで効き方が分かれやすいので、描いた大きさで確かめる。
const kinds = ["rook", "gold", "silver", "pawn", "bishop", "knight", "lance"];
async function draw(width: number, height: number, count: number, handSize?: string) {
  const screen = await render(HandStand, {
    slots: kinds.slice(0, count).map((kind) => ({ kind, name: kind, count: 1 })),
  });
  Object.assign(screen.container.style, { width: `${width}px`, height: `${height}px` });
  if (handSize) screen.container.style.setProperty("--hand-size", handSize);
  const box = screen.container.querySelector(".box")!.getBoundingClientRect();
  const pieces = [...screen.container.querySelectorAll("button")].map((button) =>
    button.getBoundingClientRect(),
  );
  return {
    sizes: [...new Set(pieces.map(({ width: size }) => Math.round(size * 10) / 10))],
    inside: pieces.every(
      (rect) =>
        rect.left >= box.left &&
        rect.right <= box.right &&
        rect.top >= box.top &&
        rect.bottom <= box.bottom,
    ),
  };
}

test.each([
  ["横", 280, 62],
  ["縦", 62, 280],
])("%s長の駒台で、駒を短い辺から 6px 引いた大きさにする", async (_, width, height) => {
  expect(await draw(width, height, 4)).toEqual({ sizes: [56], inside: true });
});

test("置く側が渡した大きさ（--hand-size）を超えない", async () => {
  expect(await draw(280, 62, 4, "min(100cqmin - 6px, 40px)")).toEqual({
    sizes: [40],
    inside: true,
  });
});

test.each([
  ["横", 200, 62],
  ["縦", 62, 200],
])("%s長の駒台に入りきらないときは、1 枠を長さ ÷ 種類の数に縮める", async (_, width, height) => {
  // 長さ 200px から内側の余白 12px と枠 2px を引き、7 種類で割る。
  expect(await draw(width, height, 7)).toEqual({ sizes: [26.6], inside: true });
});
