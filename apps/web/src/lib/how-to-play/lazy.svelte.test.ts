import { expect, test, vi } from "vitest";
import HowToPlay from "./HowToPlay.svelte";
import { loadHowToPlay } from "./lazy.ts";

test("読み込みに失敗したら読み直し、成功した Promise を使い回す", async () => {
  const load = vi
    .fn<() => Promise<typeof HowToPlay>>()
    .mockRejectedValueOnce(new Error("読み込みに失敗"))
    .mockResolvedValue(HowToPlay);
  const failed = loadHowToPlay(load);
  await expect(failed).rejects.toThrow("読み込みに失敗");

  const retry = loadHowToPlay(load);
  expect(retry).not.toBe(failed);
  await expect(retry).resolves.toBe(HowToPlay);
  expect(loadHowToPlay(load)).toBe(retry);
  expect(load).toHaveBeenCalledTimes(2);
});
