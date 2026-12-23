// oxlint-disable unicorn/require-post-message-target-origin -- BroadcastChannel は同じオリジンに配信する。
import { afterEach, expect, test, vi } from "vitest";
import { createGuestSession } from "./guest-session";
import { watchSessionRefresh } from "./session-refresh";

const channelName = "tetraboard:session";
const cleanups: (() => void)[] = [];

afterEach(() => {
  for (const cleanup of cleanups.splice(0).toReversed()) cleanup();
  vi.unstubAllGlobals();
});

function openChannel() {
  const channel = new BroadcastChannel(channelName);
  cleanups.push(() => channel.close());
  return channel;
}

test("ほかのタブの本人の知らせで読み直す", async () => {
  const invalidateAll = vi.fn<() => Promise<void>>(async () => {});
  const refresh = watchSessionRefresh(() => "none:", invalidateAll);
  cleanups.push(refresh.stop);
  const peer = openChannel();
  const reply = new Promise<MessageEvent>((resolve) =>
    peer.addEventListener("message", resolve, { once: true }),
  );

  peer.postMessage({ type: "account", key: "guest:other" });

  expect((await reply).data).toEqual({ type: "account", key: "none:", reply: true });
  expect(invalidateAll).toHaveBeenCalledTimes(1);
});

test("先のゲスト作成が終わってから、次のタブが要求を送る", async () => {
  const lockName = "tetraboard:guest";
  const first = Promise.withResolvers<void>();
  const cookieReady = Promise.withResolvers<void>();
  const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response(null, { status: 200 }));
  vi.stubGlobal("fetch", fetch);
  const peer = openChannel();
  const notice = new Promise<MessageEvent>((resolve) =>
    peer.addEventListener("message", resolve, { once: true }),
  );

  // 先に操作したタブがロックを持ち、応答を待っているところを再現する。
  const outer = navigator.locks.request(lockName, async () => {
    first.resolve();
    await cookieReady.promise;
  });
  await first.promise;
  const local = createGuestSession();
  try {
    await expect
      .poll(async () => (await navigator.locks.query()).pending?.map((l) => l.name))
      .toContain(lockName);
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    cookieReady.resolve();
    await outer;
  }
  expect((await local).status).toBe(200);
  expect(fetch).toHaveBeenCalledExactlyOnceWith("/api/session/guest", { method: "POST" });
  expect((await notice).data).toMatchObject({ type: "account", key: null });
});
