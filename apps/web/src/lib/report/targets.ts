import type { AvatarRef } from "#lib/profile/avatars.ts";
import type { RoomSnapshot } from "@tetraboard/realtime-api";
import { playerProfile, type PlayerProfile } from "#lib/profile/players.ts";

export type ReportTarget =
  | { kind: "room_name"; label: string }
  | {
      kind: "account";
      accountId: string;
      label: string;
      seat?: number;
      message?: string;
      avatar: AvatarRef;
      coverImage?: string;
    }
  | { kind: "chat_message"; messageId: string; playerId: string; label: string; body: string }
  | { kind: "board_post"; postId: string; label: string; body: string };

export type RoomReportTarget =
  | Extract<ReportTarget, { kind: "room_name" }>
  | (Extract<ReportTarget, { kind: "account" }> & { seat: number });

export function reportTargets(
  snapshot: Pick<RoomSnapshot, "name" | "seats" | "yourSeat">,
  players?: ReadonlyMap<string, PlayerProfile>,
): RoomReportTarget[] {
  const targets: RoomReportTarget[] = [{ kind: "room_name", label: snapshot.name }];
  snapshot.seats.forEach((occupant, seat) => {
    if (occupant?.kind === "human" && seat !== snapshot.yourSeat) {
      const { name, avatar, coverImage, message } = playerProfile(occupant.playerId, players);
      targets.push({
        kind: "account",
        accountId: occupant.playerId,
        label: name,
        avatar,
        ...(coverImage ? { coverImage } : {}),
        ...(message ? { message } : {}),
        seat,
      });
    }
  });
  return targets;
}
