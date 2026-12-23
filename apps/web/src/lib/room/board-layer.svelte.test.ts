import { afterEach, describe, expect, it } from "vitest";
import { boardLayer } from "./board-layer";

const ns = "http://www.w3.org/2000/svg";
let release: (() => void) | undefined;

afterEach(() => {
  release?.();
  release = undefined;
  document.body.replaceChildren();
});

function stage() {
  const board = document.createElement("div");
  const part = document.createElement("div");
  part.dataset.roomBoard = "";
  const svg = document.createElementNS(ns, "svg");
  const mark = document.createElementNS(ns, "rect");
  svg.appendChild(mark);
  part.appendChild(svg);
  board.appendChild(part);
  document.body.appendChild(board);
  return { board, part, svg, mark };
}

// MutationObserver の通知は microtask で届く。自分の書き換えの通知も届き終わるまで待つ。
async function settle() {
  for (let index = 0; index < 5; index++) await Promise.resolve();
}

describe("boardLayer", () => {
  it("盤の部品の直下の svg だけを層にする", () => {
    const { board, part, svg } = stage();
    release = boardLayer(board);
    expect(svg.style.willChange).toBe("transform");
    expect(part.style.willChange).toBe("");
    expect(board.style.willChange).toBe("");
  });

  it("盤の中が変わるたびに、見えない背景色を 1 回だけ入れ替える", async () => {
    const { board, svg, mark } = stage();
    release = boardLayer(board);
    const first = svg.style.backgroundColor;
    mark.setAttribute("x", "1");
    await settle();
    const second = svg.style.backgroundColor;
    expect(second).not.toBe(first);
    expect(second).toMatch(/rgba\(.+, 0\)/);
    mark.setAttribute("x", "2");
    await settle();
    expect(svg.style.backgroundColor).toBe(first);
  });

  it("ゲームの部品が作り直されたら、新しい svg に移る", async () => {
    const { board, part, svg } = stage();
    release = boardLayer(board);
    const next = document.createElementNS(ns, "svg");
    part.replaceChildren(next);
    await settle();
    expect(next.style.willChange).toBe("transform");
    expect(svg.style.willChange).toBe("");
  });

  it("外したら、付けた style を残さない", () => {
    const { board, svg } = stage();
    boardLayer(board)();
    expect(svg.getAttribute("style") ?? "").toBe("");
  });
});
