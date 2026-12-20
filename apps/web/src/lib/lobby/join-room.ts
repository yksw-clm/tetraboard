import { goto } from "$app/navigation";
import type { Account } from "#lib/auth.ts";
import { setArrivalNotice } from "#lib/room/arrival-notice.ts";
import { post } from "#lib/room/connection.ts";

const fallback = "席に着けませんでした。";

async function createGuest() {
  const guest = await post("/api/session/guest");
  if (!guest.ok) throw new Error("guest");
}

async function join(account: Account, roomId: string): Promise<string | undefined> {
  if (account.state === "none") await createGuest();
  const url = `/api/rooms/${encodeURIComponent(roomId)}/join`;
  let response = await post(url, {});
  if (response.status === 401) {
    await createGuest();
    response = await post(url, {});
  }
  if (response.ok) return;
  const failure = (await response.json()) as { error?: { code?: string } } | null;
  switch (failure?.error?.code) {
    case "room_full":
    case "seat_taken":
      return "満席になりました。観戦者として入りました。";
    case "already_started":
      return "対局が始まりました。観戦者として入りました。";
    default:
      return fallback;
  }
}

export async function joinRoom(account: Account, roomId: string): Promise<void> {
  const notice = await join(account, roomId).catch(() => fallback);
  if (notice) setArrivalNotice(roomId, notice);
  await goto(`/rooms/${roomId}`);
}
