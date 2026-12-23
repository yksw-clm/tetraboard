import { expect, test } from "vitest";
import { allowsOrigin } from "./origin";

test.each([
  ["PATCH", "/api/feedback/id", undefined, false],
  ["PATCH", "/api/feedback/id", "https://other.example", false],
  ["PATCH", "/api/feedback/id", "https://example.com", true],
  ["POST", "/api/session/guest", undefined, false],
  ["POST", "/api/session/guest", "https://other.example", false],
  ["POST", "/api/session/guest", "https://example.com", true],
  ["GET", "/api/session", "https://other.example", true],
  ["HEAD", "/api/session", undefined, true],
  ["OPTIONS", "/api/session", undefined, true],
  ["POST", "/api-other", undefined, true],
])("%s %s の Origin %s を判定する", (method, path, origin, allowed) => {
  const headers = new Headers();
  if (origin !== undefined) headers.set("Origin", origin);
  expect(allowsOrigin(new Request(`https://example.com${path}`, { method, headers }))).toBe(
    allowed,
  );
});
