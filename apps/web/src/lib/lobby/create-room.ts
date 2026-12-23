import { createGuestSession } from "#lib/guest-session.ts";
import { isSuspensionResponse } from "#lib/suspension/context.ts";
import { goto } from "$app/navigation";
import type { Account } from "#lib/auth.ts";
import { post } from "#lib/room/request.ts";
import { playingElsewhere } from "#lib/room/playing-elsewhere.ts";
import type { ApiError, CreateRoomResponse, PlayingElsewhere } from "#lib/room-api.ts";
import { setArrivalShare, takeArrivalShare } from "#lib/room/arrival-share.ts";
import type { PreviousRoom } from "./previous-match";

export async function createRoom(
  account: Account,
  body: {
    gameId: string;
    settings: unknown;
    name?: string;
    seat?: number;
    cpus?: PreviousRoom["cpus"];
  },
  openShare = false,
): Promise<"account_suspended" | PlayingElsewhere | undefined> {
  if (account.state === "none") {
    const guest = await createGuestSession();
    if (!guest.ok) throw new Error("guest");
  }
  const response = await post("/api/rooms", body);
  if (await isSuspensionResponse(response)) return "account_suspended";
  if (!response.ok) {
    const blocked =
      response.status === 409
        ? playingElsewhere((await response.json().catch(() => null)) as ApiError | null)
        : undefined;
    if (blocked) return blocked;
    throw new Error("create");
  }
  const { roomId } = (await response.json()) as CreateRoomResponse;
  if (openShare) setArrivalShare(roomId);
  try {
    await goto(`/rooms/${roomId}`);
    return undefined;
  } catch (error) {
    if (openShare) takeArrivalShare(roomId);
    throw error;
  }
}
