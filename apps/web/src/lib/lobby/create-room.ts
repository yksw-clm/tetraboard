import { goto } from "$app/navigation";
import type { Account } from "#lib/auth.ts";
import { post } from "#lib/room/connection.ts";
import type { CreateRoomResponse } from "#lib/room-api.ts";
import { setArrivalShare, takeArrivalShare } from "#lib/room/arrival-share.ts";
import type { PreviousMatch } from "./previous-match";

export async function createRoom(
  account: Account,
  body: {
    gameId: string;
    settings: unknown;
    name?: string;
    seat?: number;
    cpus?: PreviousMatch["cpus"];
  },
  openShare = false,
): Promise<void> {
  if (account.state === "none") {
    const guest = await post("/api/session/guest");
    if (!guest.ok) throw new Error("guest");
  }
  const response = await post("/api/rooms", body);
  if (!response.ok) throw new Error("create");
  const { roomId } = (await response.json()) as CreateRoomResponse;
  if (openShare) setArrivalShare(roomId);
  try {
    await goto(`/rooms/${roomId}`);
  } catch (error) {
    if (openShare) takeArrivalShare(roomId);
    throw error;
  }
}
