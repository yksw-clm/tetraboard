import { expect, test } from "vitest";
import { d1LimitViolations } from "./d1-limits.ts";

const hex = "[0-9A-Fa-f]";
const oldUuid = [8, 4, 4, 4, 12].map((length) => hex.repeat(length)).join("-");

test("本物の D1 の制限に当たる文を見分ける", () => {
  expect(d1LimitViolations(`SELECT 1 WHERE x NOT GLOB '${oldUuid}'`)).toEqual([
    "型の長さ（356 字）",
  ]);
  expect(d1LimitViolations("SELECT 1 WHERE x GLOB '*[^0-9A-Fa-f]*'")).toEqual([]);
  expect(d1LimitViolations("SELECT 1 WHERE x LIKE ?", ["a"])).toEqual(["LIKE の型が文字列でない"]);
  expect(d1LimitViolations(`SELECT char(${Array(128).fill(1).join(", ")})`)).toEqual([
    "char の引数の数",
  ]);
  expect(d1LimitViolations(`SELECT char(${Array(127).fill(1).join(", ")})`)).toEqual([]);
  expect(d1LimitViolations(Array(6).fill("SELECT 1").join(" UNION ALL "))).toEqual([
    "複合 SELECT の項の数",
  ]);
  expect(d1LimitViolations("SELECT ?", Array(101).fill(1))).toEqual(["引数の数"]);
  expect(d1LimitViolations("SELECT '" + "x".repeat(100_000) + "'")).toEqual(["文の長さ"]);
  // 文字列の中の括弧や UNION は数えない。
  expect(d1LimitViolations("SELECT 'UNION UNION UNION UNION UNION (a, b'")).toEqual([]);
});
