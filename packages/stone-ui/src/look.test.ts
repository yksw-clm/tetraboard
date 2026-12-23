import { expect, test } from "vitest";
import tokens from "../../ui/src/tokens.css?raw";
import defaults from "./stone.css?raw";
import {
  standardStoneLook,
  stoneBadgeStyle,
  stoneLook,
  stoneLookStyle,
  type StoneFamily,
} from "./look";

test("標準と知らない組には差し替える変数がない", () => {
  expect(standardStoneLook.vars).toEqual({});
  expect(stoneLookStyle(standardStoneLook)).toBe("");
  expect(stoneLook("reversi", "standard")).toBe(standardStoneLook);
  expect(stoneLook("gomoku", undefined)).toBe(standardStoneLook);
  expect(stoneLook("gomoku", "unknown")).toBe(standardStoneLook);
  expect(stoneLook("gomoku", "constructor")).toBe(standardStoneLook);
  expect(stoneLook("card" as StoneFamily, "clear")).toBe(standardStoneLook);
});

test("席の印には石の地の色だけを渡す", () => {
  const vars = Object.fromEntries(
    ["black", "white", "red", "blue"].flatMap((color) => [
      [`--c-stone-${color}`, "#123456"],
      [`--c-stone-${color}-edge`, "#ffffff"],
      [`--c-stone-${color}-hi`, "#eeeeee"],
    ]),
  );
  expect(stoneBadgeStyle({ id: "test", vars: { ...vars, "--c-felt": "#444444" } })).toBe(
    "--c-stone-black:#123456;--c-stone-white:#123456;--c-stone-red:#123456;--c-stone-blue:#123456;",
  );
});

function hexToken(css: string, name: string): string {
  return css.match(new RegExp(`${name}:\\s*(#[0-9a-f]{6});`, "i"))![1]!;
}

function rgb(hex: string): number[] {
  return [1, 3, 5].map((index) => Number.parseInt(hex.slice(index, index + 2), 16) / 255);
}

function luminance(channels: number[]): number {
  const [r, g, b] = channels.map((s) => (s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function contrast(a: number[], b: number[]): number {
  const x = luminance(a);
  const y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

test.each(["standard", "clear", "celadon", "indigo"])(
  "五目並べの %s の最後の手の輪は標準と同じ以上の明るさの比を持つ",
  (id) => {
    const board = hexToken(defaults, "--c-grid-board");
    const last = hexToken(tokens, "--c-gomoku-last");
    const { vars } = stoneLook("gomoku", id);
    expect(
      contrast(rgb(vars["--c-grid-board"] ?? board), rgb(vars["--stone-last-move"] ?? last)),
    ).toBeGreaterThanOrEqual(contrast(rgb(board), rgb(last)));
  },
);

function dotContrast(hex: string): number {
  const base = rgb(hex);
  return contrast(
    base,
    base.map((channel) => 0.7 + 0.3 * channel),
  );
}

test.each(["standard", "clear", "walnut", "slate"])(
  "リバーシの %s の置ける所の点は標準と同じ以上の明るさの比を持つ",
  (id) => {
    const board = hexToken(defaults, "--c-felt");
    const { vars } = stoneLook("reversi", id);
    expect(dotContrast(vars["--c-felt"] ?? board)).toBeGreaterThanOrEqual(dotContrast(board));
  },
);
