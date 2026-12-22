import { expect, test } from "vitest";
import { errorRecord } from "../src/index.ts";

test("決まった項目のうち単純な値だけを記録する", () => {
  expect(
    errorRecord("unexpected_error", {
      route: "r".repeat(201),
      status: 500,
      seat: { nested: true },
      name: "discard",
      email: "discard",
      displayName: "discard",
      text: "discard",
      body: "discard",
      token: "discard",
      ip: "discard",
      url: "discard",
      cookie: "discard",
    } as never),
  ).toEqual({ event: "unexpected_error", route: "r".repeat(200), status: 500 });
});

test("SyntaxError のメッセージとスタックの見出しを捨てる", () => {
  const input = [
    "fixture@example.invalid",
    "token_sample_" + "a".repeat(32),
    [192, 0, 2, 1].join("."),
  ].join(" ");
  const message = `${input}\n    at ${input}`;
  const error = new SyntaxError(message);
  const frame = "    at fixture (fixture.ts:1:1)";
  error.stack = [`SyntaxError: ${message}`, input, ...Array<string>(21).fill(frame)].join("\n");
  expect(errorRecord("unexpected_error", undefined, error)).toEqual({
    event: "unexpected_error",
    error: { name: "SyntaxError", stack: Array<string>(20).fill(frame).join("\n") },
  });
});

test("通常の Error のメッセージは 300 字まで記録する", () => {
  expect(errorRecord("unexpected_error", undefined, new Error("a".repeat(301)))).toMatchObject({
    error: { name: "Error", message: "a".repeat(300) },
  });
});

test.each([
  [{ private: "discard" }, "object"],
  ["discard", "string"],
])("Error でない値は型だけを記録する", (value, name) => {
  expect(errorRecord("unexpected_error", undefined, value)).toEqual({
    event: "unexpected_error",
    error: { name },
  });
});
