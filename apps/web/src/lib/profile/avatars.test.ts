import { expect, test } from "vitest";
import { autoAvatar } from "./avatars";

test.each([
  ["", "a7e7ab0a-0001-4000-8000-000000000002"],
  ["abc", "a7e7ab0a-0001-4000-8000-000000000006"],
  ["player1234", "a7e7ab0a-0001-4000-8000-000000000005"],
  ["対局", "a7e7ab0a-0001-4000-8000-000000000002"],
])("内部 ID %s の自動アイコンを固定する", (id, preset) => {
  expect(autoAvatar(id)).toBe(preset);
});
