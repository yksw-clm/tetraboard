import { expect, test } from "vitest";
import { errorRecord, sanitizedError } from "../src/index.ts";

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

test("メッセージ数の上限で閉じた接続の数をルームごとに記録する", () => {
  expect(errorRecord("ws_message_limited", { roomId: "room", count: 3 })).toEqual({
    event: "ws_message_limited",
    roomId: "room",
    count: 3,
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

test("投げ直す Error には SyntaxError の元の文やスタックを含めない", () => {
  const original = new SyntaxError("元の構文エラーの文");
  original.stack = "SyntaxError: 元の構文エラーの文\n    at original (fixture.ts:1:1)";
  const error = sanitizedError(original);
  expect(error).toBeInstanceOf(Error);
  expect(error.name).toBe("SyntaxError");
  expect(error.message).not.toBe("");
  expect(error.message).not.toContain(original.message);
  expect(error.stack).not.toContain(original.stack.split("\n")[0]);
  expect(error.stack).not.toContain("fixture.ts:1:1");
});

test("投げ直す Error の文は 300 字までで、許可したフラグだけを写す", () => {
  const original = Object.assign(new Error("a".repeat(300) + "末尾", { cause: new Error() }), {
    retryable: true,
    overloaded: false,
    remote: true,
    query: "discard",
    body: "discard",
  });
  const error = sanitizedError(original);
  expect(error.message).toBe("a".repeat(300));
  expect(error.stack).not.toContain("末尾");
  expect(error).toMatchObject({ retryable: true, overloaded: false, remote: true });
  for (const key of ["query", "body", "cause"]) expect(error).not.toHaveProperty(key);
  expect(sanitizedError({ name: "discard", message: "discard" })).toMatchObject({
    name: "Error",
    message: "An error occurred",
  });
});
