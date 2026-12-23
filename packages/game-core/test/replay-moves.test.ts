import { expect, test } from "vitest";
import { replayMoveCount } from "../src/index.ts";

test("開始を 0 手目とし、自動の出来事を前の手に含める", () => {
  const def = { automaticEvents: ["passed"] };
  const moves = (...types: string[]) =>
    replayMoveCount(
      def,
      types.map((type) => ({ type })),
    );
  expect(moves()).toBeNull();
  expect(moves("played", "started")).toBeNull();
  expect(moves("started")).toBe(0);
  expect(moves("started", "played", "passed", "passed", "resigned")).toBe(2);
  expect(moves("started", "passed", "passed", "played", "passed")).toBe(2);
  expect(replayMoveCount({}, [{ type: "started" }, { type: "passed" }])).toBe(1);
});
