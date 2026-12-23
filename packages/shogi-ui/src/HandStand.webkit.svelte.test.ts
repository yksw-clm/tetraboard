import { expect, test } from "vitest";
import { render } from "vitest-browser-svelte";
import HandStand from "./HandStand.svelte";
import LookFixture from "./LookFixture.test.svelte";
import { shogiLook } from "./look";
// oxlint-disable-next-line import/no-unassigned-import -- 駒台の余白と枠に、実際の画面と同じトークンを使う。
import "@tetraboard/ui/tokens.css";

test("ダークの駒台は持ち駒の枚数を明るい地の丸で描く", async () => {
  const screen = await render(LookFixture, { look: shogiLook("dark") });
  const count = screen.getByRole("button", { name: "歩 1枚" }).element().querySelector("span")!;
  expect(getComputedStyle(count).backgroundColor).toBe("rgb(242, 242, 242)");
});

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

test.each([
  ["横長", 280, 62, "ltr", "left"],
  ["横長", 280, 62, "rtl", "right"],
  ["縦長", 62, 280, "rtl", "top"],
])(
  "%s の駒台（%i×%i、%s）で、最初の種類を %s の端に置く",
  async (_, width, height, direction, edge) => {
    const screen = await render(HandStand, {
      slots: [
        { kind: "pawn", name: "歩", count: 1 },
        { kind: "rook", name: "飛車", count: 0 },
        { kind: "gold", name: "金", count: 1 },
      ],
    });
    Object.assign(screen.container.style, {
      width: `${width}px`,
      height: `${height}px`,
      direction,
    });
    const box = screen.container.querySelector(".box")!.getBoundingClientRect();
    const first = screen.getByRole("button", { name: "歩 1枚" }).element().getBoundingClientRect();
    const gap = {
      left: first.left - box.left,
      right: box.right - first.right,
      top: first.top - box.top,
    };
    // 内側の余白 6px と枠 1px の中に、最初の種類を置く
    expect(gap[edge as keyof typeof gap]).toBeCloseTo(7, 0);
  },
);
