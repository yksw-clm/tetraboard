import type { RoomSnapshot } from "@tetraboard/realtime-api";
import { guestName } from "#lib/room/presentation.ts";

export type ReportTarget =
  | { kind: "room_name"; label: string }
  | { kind: "account"; accountId: string; label: string; seat: number };

export function reportTargets(
  snapshot: Pick<RoomSnapshot, "name" | "seats" | "yourSeat">,
): ReportTarget[] {
  const targets: ReportTarget[] = [{ kind: "room_name", label: snapshot.name }];
  snapshot.seats.forEach((occupant, seat) => {
    if (occupant?.kind === "human" && seat !== snapshot.yourSeat) {
      targets.push({
        kind: "account",
        accountId: occupant.playerId,
        label: guestName(occupant.playerId),
        seat,
      });
    }
  });
  return targets;
}
