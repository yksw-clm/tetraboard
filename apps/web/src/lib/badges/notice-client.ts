import { badgeDefs, type BadgeGameId, type BadgeProgress } from "./catalog.ts";
import type { EarnedBadge } from "./notice.ts";

export async function readEarnedBadges(
  roomId: string,
  signal: AbortSignal,
): Promise<BadgeProgress[]> {
  try {
    const response = await fetch(`/api/rooms/${encodeURIComponent(roomId)}/badges`, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
    });
    if (!response.ok) return [];
    const { gameId, badges }: { gameId?: BadgeGameId; badges: EarnedBadge[] } =
      await response.json();
    if (!gameId) return [];
    return badgeDefs(gameId).flatMap((def) => {
      const badge = badges.find(({ kind }) => kind === def.kind);
      if (!badge) return [];
      const { tier, count } = badge;
      return [{ def, tier, count, next: tier === 3 ? null : def.thresholds[tier] }];
    });
  } catch {
    return [];
  }
}
