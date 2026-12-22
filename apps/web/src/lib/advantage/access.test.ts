import { expect, test } from "vitest";
import { advantageAccess, advantageGameIds } from "./access";
import { loadedAdvantageGameIds } from "./games";

test("Worker と同じゲームを対象にし、資格と入口の設定で切り替える", () => {
  expect(advantageGameIds).toEqual(loadedAdvantageGameIds);
  expect(advantageAccess("four-reversi", true, true)).toBe("hidden");
  expect(advantageAccess("reversi", false, false)).toBe("hidden");
  expect(advantageAccess("reversi", true, false)).toBe("graph");
  expect(advantageAccess("reversi", false, true)).toBe("entry");
  expect(advantageAccess("reversi", true, true)).toBe("graph");
});
