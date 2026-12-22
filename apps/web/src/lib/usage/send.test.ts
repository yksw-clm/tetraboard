import { afterEach, expect, test, vi } from "vitest";
import { sendUsage } from "./send";

afterEach(() => {
  vi.unstubAllGlobals();
});

test("1 分に 20 件まで送り、送れなくても例外を出さない", async () => {
  const fetch = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => {
    throw new TypeError("offline");
  });
  vi.stubGlobal("fetch", fetch);
  const start = 1_000_000;
  for (let i = 0; i < 25; i++) sendUsage({ type: "visit", path: "/" }, start + i);
  expect(fetch).toHaveBeenCalledTimes(20);
  expect(fetch).toHaveBeenCalledWith("/api/usage", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type: "visit", path: "/" }),
    credentials: "same-origin",
    keepalive: true,
  });

  // 1 分たてば、また送れる。
  sendUsage({ type: "visit", path: "/" }, start + 60_000);
  expect(fetch).toHaveBeenCalledTimes(21);
  await Promise.resolve();
});
