import { expect, test } from "vitest";
import { boardTopicDescription } from "./seo";

test("説明の空白をまとめ、120 書記素の境目で省略する", () => {
  const family = "👩‍👩‍👧‍👦";
  const prefix = family.repeat(118) + " 字";
  expect(boardTopicDescription("  " + family.repeat(118) + "\n\t 字 ")).toBe(prefix);
  expect(boardTopicDescription(prefix + family)).toBe(prefix + "…");
});
