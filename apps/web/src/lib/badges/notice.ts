import type { RoomSnapshot } from "@tetraboard/realtime-api";
import {
  badgeDefs,
  badgeTier,
  type BadgeGameId,
  type BadgeKind,
  type BadgeProgress,
} from "./catalog.ts";

export type BadgeDelta = Record<BadgeKind, number>;
export type EarnedBadge = Pick<BadgeProgress, "tier" | "count"> & { kind: BadgeKind };

export function badgeCountCaps(gameId: BadgeGameId, delta: BadgeDelta): Partial<BadgeDelta> {
  const caps: Partial<BadgeDelta> = {};
  for (const { kind, thresholds } of badgeDefs(gameId)) {
    if (delta[kind] > 0) caps[kind] = thresholds[2] + delta[kind];
  }
  return caps;
}

export function badgeRaises(
  gameId: BadgeGameId,
  after: Record<BadgeKind, number>,
  delta: BadgeDelta,
): BadgeProgress[] {
  return badgeDefs(gameId).flatMap((def) => {
    const count = after[def.kind];
    const tier = badgeTier(def.thresholds, count);
    const before = badgeTier(def.thresholds, count - delta[def.kind]);
    return tier > before
      ? [{ def, count, tier, next: tier === 3 ? null : def.thresholds[tier] }]
      : [];
  });
}

export function badgeNoticeEligible(snapshot: RoomSnapshot): boolean {
  return (
    snapshot.yourSeat !== null &&
    snapshot.outcome !== null &&
    snapshot.outcome.placements.every(({ team }) => team === undefined) &&
    (snapshot.rated !== null ||
      snapshot.tournament !== null ||
      snapshot.seats.every((seat) => seat?.kind !== "cpu"))
  );
}
