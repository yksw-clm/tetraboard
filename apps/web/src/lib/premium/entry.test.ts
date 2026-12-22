import { expect, test } from "vitest";
import { premiumEntry } from "./entry";

test("資格があれば特典を出し、資格がなければ受付中だけ入口を出す", () => {
  expect(premiumEntry(true, true)).toBe("perk");
  expect(premiumEntry(true, false)).toBe("perk");
  expect(premiumEntry(false, true)).toBe("entry");
  expect(premiumEntry(false, false)).toBe("hidden");
});
