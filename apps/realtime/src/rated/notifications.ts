import { exports } from "cloudflare:workers";
import { logError } from "@tetraboard/error-log";
import type { PlayerId } from "@tetraboard/realtime-api";

/**
 * 待ち行列への知らせは 1 回だけ送り、失敗は記録だけにする。届かなければ待ち行列の 90 秒の見切りで片付く。
 * 例外を Alarm に上げると、同じ Alarm の残り（取りやめの知らせ、保存、索引）が飛ばされるため（ADR 0121 決定 7）。
 */
export async function deliverRatedNotice(
  entry: "ratedStarted" | "ratedAborted",
  send: () => Promise<void>,
): Promise<void> {
  try {
    await send();
  } catch (error) {
    try {
      logError("rated_queue_notice_failed", { entry }, error);
    } catch {
      // 記録にも失敗したときは、そのまま続ける。
    }
  }
}

export function ratedStarted(roomId: string): Promise<void> {
  return deliverRatedNotice("ratedStarted", () =>
    exports.MatchQueue.getByName("rated").ratedStarted({ roomId }),
  );
}

export function ratedAborted(roomId: string, returnees: readonly PlayerId[]): Promise<void> {
  return deliverRatedNotice("ratedAborted", () =>
    exports.MatchQueue.getByName("rated").ratedAborted({ roomId, returnees }),
  );
}
