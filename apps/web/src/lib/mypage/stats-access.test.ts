import { expect, test } from "vitest";
import { statsAccess } from "./stats-access.ts";

test("Premium の資格と受付の状態で入口を切り替える", () => {
  expect(statsAccess(false, false)).toBe("hidden");
  expect(statsAccess(false, true)).toBe("entry");
  expect(statsAccess(true, false)).toBe("stats");
  expect(statsAccess(true, true)).toBe("stats");
});
