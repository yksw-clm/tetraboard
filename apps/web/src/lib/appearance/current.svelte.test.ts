import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  appearanceSaveDelay,
  createCurrentAppearance,
  type SendAppearance,
} from "./current.svelte";

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const access = (shogi: string) => ({
  appearance: { shogi, reversi: "standard", gomoku: "standard" },
  premium: true,
  canSave: true,
});

test.each(["network", "premium_required"])("保存失敗（%s）で元の組に戻す", async (failure) => {
  const request = Promise.withResolvers<Response>();
  const fetch = vi.fn<typeof globalThis.fetch>(() => request.promise);
  vi.stubGlobal("fetch", fetch);
  const current = createCurrentAppearance(access("clear"));

  const saved = current.choose("shogi", "dark");
  expect(current.appearance.shogi).toBe("dark");
  await vi.advanceTimersByTimeAsync(appearanceSaveDelay);
  if (failure === "network") request.reject(new Error("network"));
  else request.resolve(Response.json({ error: { code: failure } }, { status: 403 }));

  expect(await saved).toBe(false);
  expect(current.appearance.shogi).toBe("clear");
  expect(fetch).toHaveBeenCalledWith("/api/account/appearance/shogi", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: '{"choice":"dark"}',
    keepalive: true,
  });
});

test("続けて選んだときは、最後に選んだ組だけを保存する", async () => {
  const send = vi.fn<SendAppearance>(async () => true);
  const current = createCurrentAppearance(access("standard"), { send });

  const results = [
    current.choose("shogi", "clear"),
    current.choose("shogi", "dark"),
    current.choose("shogi", "futamoji"),
  ];
  await vi.advanceTimersByTimeAsync(appearanceSaveDelay);

  expect(await Promise.all(results)).toEqual([true, true, true]);
  expect(send.mock.calls).toEqual([["shogi", "futamoji"]]);
  expect(current.appearance.shogi).toBe("futamoji");
});

test("先に送った保存が終わるまで次を送らず、あとから届いても古い組に戻らない", async () => {
  const first = Promise.withResolvers<boolean>();
  const send = vi
    .fn<SendAppearance>()
    .mockReturnValueOnce(first.promise)
    .mockResolvedValueOnce(true);
  const current = createCurrentAppearance(access("standard"), { send });

  const a = current.choose("shogi", "clear");
  await vi.advanceTimersByTimeAsync(appearanceSaveDelay);
  const b = current.choose("shogi", "dark");
  await vi.advanceTimersByTimeAsync(appearanceSaveDelay);
  expect(send.mock.calls).toEqual([["shogi", "clear"]]);

  first.resolve(true);
  expect(await Promise.all([a, b])).toEqual([true, true]);
  expect(send.mock.calls).toEqual([
    ["shogi", "clear"],
    ["shogi", "dark"],
  ]);
  expect(current.appearance.shogi).toBe("dark");
});

test("最後の組を保存できなければ、最後に保存できた組に戻す", async () => {
  const send = vi.fn<SendAppearance>().mockResolvedValueOnce(true).mockResolvedValueOnce(false);
  const current = createCurrentAppearance(access("standard"), { send });

  expect(
    await (async () => {
      const saved = current.choose("shogi", "clear");
      await vi.advanceTimersByTimeAsync(appearanceSaveDelay);
      return saved;
    })(),
  ).toBe(true);
  const last = current.choose("shogi", "dark");
  await vi.advanceTimersByTimeAsync(appearanceSaveDelay);

  expect(await last).toBe(false);
  expect(current.appearance.shogi).toBe("clear");
});

test("閉じるときは待たずに保存を送る", async () => {
  const send = vi.fn<SendAppearance>(async () => true);
  const current = createCurrentAppearance(access("standard"), { send });

  const saved = current.choose("shogi", "dark");
  current.flush();

  expect(await saved).toBe(true);
  expect(send.mock.calls).toEqual([["shogi", "dark"]]);
});

test("data を読み直しても、このページで選んだ組は前の組に戻らない", async () => {
  const send = vi.fn<SendAppearance>(async () => true);
  const current = createCurrentAppearance({ ...access("standard"), premium: false }, { send });

  // 選んでいない間は、読み直した値に合わせる。
  current.sync({ ...access("clear"), premium: true });
  expect(current.appearance.shogi).toBe("clear");
  expect(current.premium).toBe(true);

  current.choose("shogi", "dark");
  // 保存の途中と、保存のあとに、古い値で読み直す。
  current.sync(access("clear"));
  expect(current.appearance.shogi).toBe("dark");
  await vi.advanceTimersByTimeAsync(appearanceSaveDelay);
  current.sync(access("clear"));
  expect(current.appearance.shogi).toBe("dark");
});
