import type { AvatarRef } from "#lib/profile/avatars.ts";
import type { RoomSnapshot } from "@tetraboard/realtime-api";
import { playerProfile, type PlayerProfile } from "#lib/profile/players.ts";

export type ReportTarget =
  | { kind: "room_name"; label: string }
  | {
      kind: "account";
      accountId: string;
      label: string;
      seat: number;
      avatar: AvatarRef;
      coverImage?: string;
    }
  | { kind: "chat_message"; messageId: string; playerId: string; label: string; body: string }
  | { kind: "board_post"; postId: string; label: string; body: string };

export function reportTargets(
  snapshot: Pick<RoomSnapshot, "name" | "seats" | "yourSeat">,
  players?: ReadonlyMap<string, PlayerProfile>,
): Exclude<ReportTarget, { kind: "chat_message" | "board_post" }>[] {
  const targets: Exclude<ReportTarget, { kind: "chat_message" | "board_post" }>[] = [
    { kind: "room_name", label: snapshot.name },
  ];
  snapshot.seats.forEach((occupant, seat) => {
    if (occupant?.kind === "human" && seat !== snapshot.yourSeat) {
      const { name, avatar, coverImage } = playerProfile(occupant.playerId, players);
      targets.push({
        kind: "account",
        accountId: occupant.playerId,
        label: name,
        avatar,
        ...(coverImage ? { coverImage } : {}),
        seat,
      });
    }
  });
  return targets;
}
