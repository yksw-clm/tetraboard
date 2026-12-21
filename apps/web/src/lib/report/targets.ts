import type { RoomSnapshot } from "@tetraboard/realtime-api";
import { playerProfile, type PlayerProfile } from "#lib/profile/players.ts";

export type ReportTarget =
  | { kind: "room_name"; label: string }
  | { kind: "account"; accountId: string; label: string; seat: number }
  | { kind: "chat_message"; messageId: string; label: string; body: string };

export function reportTargets(
  snapshot: Pick<RoomSnapshot, "name" | "seats" | "yourSeat">,
  players?: ReadonlyMap<string, PlayerProfile>,
): Exclude<ReportTarget, { kind: "chat_message" }>[] {
  const targets: Exclude<ReportTarget, { kind: "chat_message" }>[] = [
    { kind: "room_name", label: snapshot.name },
  ];
  snapshot.seats.forEach((occupant, seat) => {
    if (occupant?.kind === "human" && seat !== snapshot.yourSeat) {
      targets.push({
        kind: "account",
        accountId: occupant.playerId,
        label: playerProfile(occupant.playerId, players).name,
        seat,
      });
    }
  });
  return targets;
}
