import { expect, test } from "vitest";
import { forbiddenServerModules } from "./server-cpu-guard";

test("将棋の CPU のモジュールだけを、サーバーに入れないものとして拾う", () => {
  expect(
    forbiddenServerModules([
      "/repo/packages/shogi/src/cpu/choose.ts",
      "C:\\repo\\packages\\shogi\\src\\cpu\\evaluate.ts",
      "/repo/packages/shogi/src/rules.ts",
      "/repo/packages/four-shogi/src/cpu/choose.ts",
    ]),
  ).toEqual([
    "/repo/packages/shogi/src/cpu/choose.ts",
    "C:\\repo\\packages\\shogi\\src\\cpu\\evaluate.ts",
  ]);
});
