import { expect, test } from "vitest";
// oxlint-disable-next-line import/no-unassigned-import -- 画面と同じトークンを読む。
import "../src/tokens.css";
import { readDuration, readEase } from "../src/motion";

// 開閉の動き（motion.ts）は、CSS と同じトークンを JavaScript で読む。形が変わると曲線や時間が
// CSS の部品とずれるので、今のトークンが読める形であることを確かめる（ADR 0065 の決定 1）。
test("動きのトークンは motion.ts が読める形で書いてある", () => {
  const style = getComputedStyle(document.documentElement);
  for (const name of ["--ease-enter", "--ease-exit", "--ease-move"]) {
    expect(() => readEase(style.getPropertyValue(name))).not.toThrow();
  }
  for (const name of ["--dur-fast", "--dur-base", "--dur-slow"]) {
    expect(() => readDuration(style.getPropertyValue(name))).not.toThrow();
  }
});

test("cubic-bezier() 以外の曲線と単位のない時間は読まずに知らせる", () => {
  expect(() => readEase("ease-out")).toThrow("cubic-bezier()");
  expect(() => readEase("linear(0, 1)")).toThrow("cubic-bezier()");
  expect(() => readDuration("200")).toThrow("ms か s");
  expect(readDuration("0.2s")).toBe(200);
  // 本番のビルドが CSS を縮めた形（ADR 0066）。
  expect(readDuration(".28s")).toBe(280);
  expect(readDuration("0s")).toBe(0);
  expect(readEase("cubic-bezier(.2,0,0,1)")(1)).toBe(1);
  // トークンがない（読んでいない、要素が外れた）ときは動かさない。
  expect(readDuration("")).toBe(0);
  expect(readEase("")(0.3)).toBe(0.3);
  expect(readEase("cubic-bezier(0, 0, 1, 1)")(0.5)).toBeCloseTo(0.5);
});
