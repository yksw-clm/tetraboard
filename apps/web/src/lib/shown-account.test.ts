import { expect, test } from "vitest";
import { isAccountChanged } from "./shown-account";

test("409 の account_changed を認識し、元の本文は残す", async () => {
  const body = { error: { code: "account_changed" } };
  const response = Response.json(body, { status: 409 });
  expect(await isAccountChanged(response)).toBe(true);
  expect(await response.json()).toEqual(body);
});

test.each([
  [403, '{"error":{"code":"account_changed"}}'],
  [409, '{"error":{"code":"topic_closed"}}'],
  [409, "JSON ではない"],
  [409, "null"],
])("本人の変更以外の応答は区別する（%s、%s）", async (status, body) => {
  expect(await isAccountChanged(new Response(body, { status }))).toBe(false);
});
