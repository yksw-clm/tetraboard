import { afterEach, expect, test, vi } from "vitest";
import { createCurrentAppearance } from "./current.svelte";

afterEach(() => vi.unstubAllGlobals());

test.each(["network", "premium_required"])("保存失敗（%s）で元の組に戻す", async (failure) => {
  const request = Promise.withResolvers<Response>();
  const fetch = vi.fn<typeof globalThis.fetch>(() => request.promise);
  vi.stubGlobal("fetch", fetch);
  const current = createCurrentAppearance({
    appearance: { shogi: "clear" },
    premium: true,
    canSave: true,
  });

  const saved = current.choose("shogi", "dark");
  expect(current.appearance.shogi).toBe("dark");
  if (failure === "network") request.reject(new Error("network"));
  else request.resolve(Response.json({ error: { code: failure } }, { status: 403 }));

  expect(await saved).toBe(false);
  expect(current.appearance.shogi).toBe("clear");
  expect(fetch).toHaveBeenCalledWith("/api/account/appearance/shogi", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: '{"choice":"dark"}',
  });
});

test("保存を順番に送り、最後の組を保存できなければ保存済みの組に戻す", async () => {
  const request = Promise.withResolvers<Response>();
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockReturnValueOnce(request.promise)
    .mockResolvedValueOnce(new Response(null, { status: 429 }));
  vi.stubGlobal("fetch", fetch);
  const current = createCurrentAppearance({
    appearance: { shogi: "standard" },
    premium: true,
    canSave: true,
  });

  const first = current.choose("shogi", "clear");
  const last = current.choose("shogi", "dark");
  expect(current.appearance.shogi).toBe("dark");
  await Promise.resolve();
  expect(fetch).toHaveBeenCalledTimes(1);
  request.resolve(new Response(null, { status: 204 }));

  expect(await first).toBe(true);
  expect(await last).toBe(false);
  expect(current.appearance.shogi).toBe("clear");
  expect(fetch).toHaveBeenCalledTimes(2);
});
