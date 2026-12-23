import type { ApiError, PlayingElsewhere } from "#lib/room-api.ts";

export const playingElsewhereMessage = "ほかの対局を指しています";

export function playingElsewhere(body: ApiError | null): PlayingElsewhere | undefined {
  if (
    body?.error?.code === "playing_elsewhere" &&
    "roomId" in body &&
    typeof body.roomId === "string"
  ) {
    return { code: body.error.code, roomId: body.roomId };
  }
}

export function playingRoomHref(roomId: string): string {
  return `/rooms/${encodeURIComponent(roomId)}`;
}
