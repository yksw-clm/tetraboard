import { expect, test } from "vitest";
import { seededRandom } from "../src/index.ts";

const sequence = (seed: number) => {
  const random = seededRandom(seed);
  return Array.from({ length: 32 }, () => random());
};

test("種から再現可能な [0, 1) の乱数列を作る", () => {
  const values = sequence(42);
  expect(values).toEqual(sequence(42));
  expect(values).not.toEqual(sequence(43));
  expect(new Set(values).size).toBeGreaterThan(1);
  expect(values.every((value) => value >= 0 && value < 1)).toBe(true);
});
