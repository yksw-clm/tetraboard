import type { PlayerId } from "@tetraboard/realtime-api";
import type { LoadedRoom } from "./room.ts";

/**
 * 開いている接続のうち、退室していない人間の席を持つ人を重複なく数える。
 * 脱落していても数え、観戦者と CPU は除く。ルーム一覧と片付けで使い、
 * TB-45 の CPU だけの対局の判定と TB-47 の切断処理でも使う。
 */
export function connectedHumans(
  room: LoadedRoom,
  socketPlayerIds: Iterable<PlayerId | null>,
): ReadonlySet<PlayerId> {
  const connected = new Set(socketPlayerIds);
  const humans = new Set<PlayerId>();
  for (const [seat, occupant] of room.seats.entries()) {
    if (
      occupant?.kind === "human" &&
      !room.leftSeats.has(seat) &&
      connected.has(occupant.playerId)
    ) {
      humans.add(occupant.playerId);
    }
  }
  return humans;
}
