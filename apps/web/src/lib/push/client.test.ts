import { afterEach, expect, test, vi } from "vitest";
import { setGames } from "./client.ts";

afterEach(() => vi.unstubAllGlobals());

test("公開鍵が替わると古い購読を外し、新しい鍵で購読する", async () => {
  const unsubscribe = vi.fn<PushSubscription["unsubscribe"]>(async () => true);
  const getSubscription = async () => ({
    options: { applicationServerKey: Uint8Array.of(1, 2, 3).buffer },
    unsubscribe,
  });
  const json = { endpoint: "https://fcm.googleapis.com/wp/new" };
  const subscribe = vi.fn<
    (options: PushSubscriptionOptionsInit) => Promise<{ toJSON(): PushSubscriptionJSON }>
  >(async () => ({ toJSON: () => json }));
  vi.stubGlobal("navigator", {
    serviceWorker: {
      getRegistration: async () => ({ active: {}, pushManager: { getSubscription, subscribe } }),
    },
  });
  const games = { "four-shogi": true, "four-reversi": false };
  const fetcher = vi.fn<typeof fetch>(async () => Response.json({ games }));
  vi.stubGlobal("fetch", fetcher);

  expect(await setGames("AQIE", games)).toEqual(games);
  expect(unsubscribe).toHaveBeenCalledExactlyOnceWith();
  expect(subscribe).toHaveBeenCalledExactlyOnceWith({
    userVisibleOnly: true,
    applicationServerKey: Uint8Array.of(1, 2, 4),
  });
  expect(unsubscribe).toHaveBeenCalledBefore(subscribe);
  expect(fetcher).toHaveBeenCalledExactlyOnceWith(
    "/api/push/subscription",
    expect.objectContaining({ body: JSON.stringify({ ...json, games }) }),
  );
});
