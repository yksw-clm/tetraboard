import { expect, test } from "vitest";
import clearPieces from "../assets/pieces-clear.webp?no-inline";
import darkPieces from "../assets/pieces-dark.webp?no-inline";
import futamojiPieces from "../assets/pieces-futamoji.webp?no-inline";
import { shogiLook, standardLook } from "./look";

test.each([
  ["clear", clearPieces],
  ["dark", darkPieces],
  ["futamoji", futamojiPieces],
])("%s は組ごとの駒と無地の盤を使う", (id, pieces) => {
  expect(shogiLook(id)).toMatchObject({ id, pieces, board: null });
});

test("知らない組の ID は標準で描く", () => {
  expect(shogiLook("unknown")).toBe(standardLook);
});

// ADR 0139 の決定 2: 盤の上の印は、標準と同じくらい見えること。
// 標準の盤は木目の絵なので、地の色（--c-wood の既定値）で比べる。
const standard = {
  "--c-wood": "#e2a62c",
  "--c-shogi-mark": "#c2410c",
  "--c-danger": "#b3261e",
};
const lastMove = { rgb: [255, 240, 200], alpha: 0.45 };

function rgb(hex: string) {
  return [1, 3, 5].map((index) => Number.parseInt(hex.slice(index, index + 2), 16));
}
function luminance([r, g, b]: number[]) {
  const [lr, lg, lb] = [r!, g!, b!].map((value) => {
    const c = value / 255;
    return c <= 0.039_28 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * lr! + 0.7152 * lg! + 0.0722 * lb!;
}
function contrast(a: number[], b: number[]) {
  const [high, low] = [luminance(a), luminance(b)].toSorted((x, y) => y - x);
  return (high! + 0.05) / (low! + 0.05);
}
function marks(vars: Readonly<Record<string, string>>) {
  const color = (name: keyof typeof standard) => rgb(vars[name] ?? standard[name]);
  const wood = color("--c-wood");
  const overlay = wood.map(
    (value, index) => lastMove.rgb[index]! * lastMove.alpha + value * (1 - lastMove.alpha),
  );
  return {
    lastMove: contrast(overlay, wood),
    target: contrast(color("--c-shogi-mark"), wood),
    check: contrast(color("--c-danger"), wood),
  };
}

test.each(["clear", "dark", "futamoji"])("%s の盤の上の印は標準と同じくらい見える", (id) => {
  const base = marks(standardLook.vars);
  const look = marks(shogiLook(id).vars);
  expect(look.lastMove).toBeGreaterThanOrEqual(base.lastMove);
  expect(look.target).toBeGreaterThanOrEqual(base.target - 0.01);
  expect(look.check).toBeGreaterThanOrEqual(base.check - 0.01);
});
