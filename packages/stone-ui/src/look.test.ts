import { expect, test } from "vitest";
import tokens from "../../ui/src/tokens.css?raw";
import defaults from "./stone.css?raw";
import { standardStoneLook, stoneLooks, stoneLook, stoneLookStyle, type StoneFamily } from "./look";

test("標準と知らない組には差し替える変数がない", () => {
  expect(standardStoneLook.vars).toEqual({});
  expect(stoneLookStyle(standardStoneLook)).toBe("");
  expect(stoneLook("reversi", "standard")).toBe(standardStoneLook);
  expect(stoneLook("gomoku", undefined)).toBe(standardStoneLook);
  expect(stoneLook("gomoku", "unknown")).toBe(standardStoneLook);
  expect(stoneLook("gomoku", "constructor")).toBe(standardStoneLook);
  expect(stoneLook("card" as StoneFamily, "clear")).toBe(standardStoneLook);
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

const gridBoard = hexToken(defaults, "--c-grid-board");
const felt = hexToken(defaults, "--c-felt");

test.each(["standard", ...Object.keys(stoneLooks.gomoku)])(
  "五目並べの %s の最後の手の輪と禁手の印は標準以上の明るさの比を持つ",
  (id) => {
    const { vars } = stoneLook("gomoku", id);
    const board = rgb(vars["--c-grid-board"] ?? gridBoard);
    const last = hexToken(tokens, "--c-gomoku-last");
    const forbidden = hexToken(tokens, "--c-danger");
    expect(contrast(board, rgb(vars["--last-move-mark"] ?? last))).toBeGreaterThanOrEqual(
      contrast(rgb(gridBoard), rgb(last)),
    );
    expect(contrast(board, rgb(vars["--stone-forbidden"] ?? forbidden))).toBeGreaterThanOrEqual(
      contrast(rgb(gridBoard), rgb(forbidden)),
    );
  },
);

function dotContrast(board: string, dot = "rgb(255 255 255 / 70%)"): number {
  const [, r, g, b, opacity] = dot.match(/^rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)%\)$/)!;
  const alpha = Number(opacity) / 100;
  const base = rgb(board);
  const blended = [r, g, b].map(
    (channel, index) => (Number(channel) / 255) * alpha + base[index]! * (1 - alpha),
  );
  return contrast(base, blended);
}

test.each(["standard", ...Object.keys(stoneLooks.reversi)])(
  "リバーシの %s の置ける所の点は標準以上の明るさの比を持つ",
  (id) => {
    const { vars } = stoneLook("reversi", id);
    expect(dotContrast(vars["--c-felt"] ?? felt, vars["--stone-dot"])).toBeGreaterThanOrEqual(
      dotContrast(felt),
    );
  },
);

test.each(Object.entries(stoneLooks))(
  "%s の組は席の印の縁を変えず、すき間は盤の色を使う",
  (_, looks) => {
    for (const vars of Object.values(looks)) {
      expect(vars).not.toHaveProperty("--c-stone-badge-edge");
      expect([undefined, "var(--c-grid-board)"]).toContain(vars["--stone-last-move-gap"]);
    }
  },
);
