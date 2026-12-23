import type { PlayingElsewhere } from "#lib/room-api.ts";
import { goto } from "$app/navigation";
import type { Account } from "#lib/auth.ts";
import { setArrivalNotice } from "#lib/room/arrival-notice.ts";
import { requestJoin } from "#lib/room/request.ts";

/** 参加できなかった理由を、ルームの画面に出すお知らせにする（ADR 0042 決定 4）。 */
function noticeFor(code: string | undefined): string {
  switch (code) {
    case "room_full":
    case "seat_taken":
      return "満席になりました。観戦者として入りました。";
    case "already_started":
      return "対局が始まりました。観戦者として入りました。";
    default:
      return "席に着けませんでした。";
  }
}

/** ロビーの「参加する」。席を指定せずに参加する。ほかの対局を指しているときはロビーに残る。 */
export async function joinRoom(
  account: Account,
  roomId: string,
): Promise<"account_suspended" | PlayingElsewhere | undefined> {
  const result = await requestJoin(roomId, { guestFirst: account.state === "none" });
  if (!result.ok && result.code === "account_suspended") return result.code;
  if (!result.ok && result.code === "playing_elsewhere" && result.roomId)
    return { code: result.code, roomId: result.roomId };
  if (!result.ok) setArrivalNotice(roomId, noticeFor(result.code));
  await goto(`/rooms/${roomId}`);
  return undefined;
}
