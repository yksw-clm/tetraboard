import { logError } from "@tetraboard/error-log";

// 例外を Alarm に上げると、同じ Alarm の残り（取りやめの知らせ、保存、索引）が飛ばされる。
export async function deliverRoomNotice(
  event: "rated_queue_notice_failed" | "tournament_queue_notice_failed",
  entry: string,
  send: () => Promise<void>,
): Promise<void> {
  try {
    await send();
  } catch (error) {
    try {
      logError(event, { entry }, error);
    } catch {
      // 記録にも失敗したときは、そのまま続ける。
    }
  }
}
