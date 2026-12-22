import { expect, test, vi } from "vitest";
import { deliverRatedNotice } from "../src/rated/notifications.ts";

test("待ち行列への知らせの失敗は記録だけにして、呼んだ処理に上げない", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    await expect(
      deliverRatedNotice("ratedAborted", () => Promise.reject(new Error("届かない"))),
    ).resolves.toBeUndefined();
    expect(log).toHaveBeenCalledWith(
      expect.objectContaining({ event: "rated_queue_notice_failed", entry: "ratedAborted" }),
    );
  } finally {
    log.mockRestore();
  }
});
