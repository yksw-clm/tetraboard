import { expect, test, vi } from "vitest";
import { lazy } from "./lazy.ts";

test("読み込みに失敗したら読み直し、成功した Promise を使い回す", async () => {
  const importer = vi
    .fn<() => Promise<string>>()
    .mockRejectedValueOnce(new Error("読み込みに失敗"))
    .mockResolvedValue("本文");
  const sheet = lazy(importer);
  const failed = sheet.load();
  await expect(failed).rejects.toThrow("読み込みに失敗");

  const retry = sheet.load();
  expect(retry).not.toBe(failed);
  await expect(retry).resolves.toBe("本文");
  expect(sheet.load()).toBe(retry);
  expect(importer).toHaveBeenCalledTimes(2);
});
