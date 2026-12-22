import { isPlacement, placementGames } from "@tetraboard/rating/public";
import type { RatedRoomInfo } from "@tetraboard/realtime-api";
import type { RatedStanding } from "#lib/rating/standing.ts";

export function ratedSeatResult(rated: RatedRoomInfo | null | undefined, seat: number) {
  if (!rated?.result || rated.result.excluded) return null;
  const before = rated.seats[seat];
  const after = rated.result.changes[seat];
  if (!before || before.games === null || !after) return null;
  // スナップショットの控えと結果は、どちらも公開レートに換算済み。
  return {
    before: before.rating,
    after: after.rating,
    delta: after.rating - before.rating,
    games: after.games,
    placement: isPlacement(before.games),
    remaining: Math.max(0, placementGames - after.games),
  };
}

export function signedDelta(delta: number) {
  return delta > 0 ? `+${delta}` : delta < 0 ? `−${-delta}` : "±0";
}

export function resultStanding(
  result: NonNullable<ReturnType<typeof ratedSeatResult>>,
  standing: RatedStanding,
) {
  if (standing.games < result.games || result.remaining > 0 || standing.rank === null) return null;
  return {
    before: result.placement ? null : standing.beforeRank,
    after: standing.rank,
  };
}
