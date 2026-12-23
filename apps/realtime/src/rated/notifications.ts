import { exports } from "cloudflare:workers";
import { deliverRoomNotice } from "../room/notifications.ts";
import type { PlayerId } from "@tetraboard/realtime-api";

// 失敗は記録だけにする。届かなければ待ち行列の 90 秒の見切りで片付く（ADR 0121 決定 7）。
export function deliverRatedNotice(
  entry: "ratedStarted" | "ratedAborted",
  send: () => Promise<void>,
): Promise<void> {
  return deliverRoomNotice("rated_queue_notice_failed", entry, send);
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
