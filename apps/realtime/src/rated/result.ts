import type { Outcome, RatingMethod } from "@tetraboard/game-core";
import { rateElo, rateSkill } from "@tetraboard/rating";
import type { RatingChange, RatingSnapshot } from "@tetraboard/rating-store";
import type { RatedSeat } from "../room/room.ts";

/** 終局時の控えと順位から、席順で人間の変化を計算する（ADR 0121 決定 8）。 */
export function calculateRatedResult(
  method: RatingMethod,
  seats: readonly RatedSeat[],
  placements: Outcome<unknown>["placements"],
): readonly (RatingChange | null)[] {
  const ranksBySeat = new Map(placements.map(({ seat, rank }) => [seat, rank]));
  if (placements.length !== seats.length || ranksBySeat.size !== seats.length) {
    throw new Error("順位と席の数が合いません");
  }
  const ranks = seats.map((_, seat) => {
    const rank = ranksBySeat.get(seat);
    if (rank === undefined) throw new Error("席の順位がありません");
    return rank;
  });
  const snapshots = seats.map(({ accountId, rating, sigma, games }): RatingSnapshot | null => {
    if (accountId === null) return null;
    if (games === null || !Number.isSafeInteger(games + 1))
      throw new Error("局数が正しくありません");
    return { accountId, rating, sigma, games };
  });

  if (method === "elo") {
    const [first, second] = seats.map(({ rating }, seat) => {
      const snapshot = snapshots[seat];
      if (snapshot == null) return { kind: "cpu" as const, rating };
      if (snapshot.sigma !== null) throw new Error("Elo の控えに σ があります");
      return { kind: "human" as const, rating, games: snapshot.games };
    });
    const [firstRank, secondRank] = ranks;
    if (
      seats.length !== 2 ||
      !first ||
      !second ||
      firstRank === undefined ||
      secondRank === undefined
    ) {
      throw new Error("Elo の席数が正しくありません");
    }
    const changes = rateElo([first, second], [firstRank, secondRank]);
    return snapshots.map((snapshot, seat) => {
      const change = changes[seat];
      return snapshot === null || change == null
        ? null
        : checkedChange({ snapshot, ...change, sigma: null });
    });
  }
  if (method !== "skill") throw new Error("レートの方式が正しくありません");

  const changes = rateSkill(
    seats.map(({ rating: mu }, seat) => {
      const snapshot = snapshots[seat];
      if (snapshot == null) return { kind: "cpu" as const, mu };
      if (snapshot.sigma === null) throw new Error("OpenSkill の控えに σ がありません");
      return { kind: "human" as const, mu, sigma: snapshot.sigma, games: snapshot.games };
    }),
    ranks,
  );
  return snapshots.map((snapshot, seat) => {
    const change = changes[seat];
    return snapshot === null || change == null
      ? null
      : checkedChange({
          snapshot,
          rating: change.mu,
          sigma: change.sigma,
          games: change.games,
        });
  });
}

function checkedChange(change: RatingChange): RatingChange {
  if (
    !Number.isFinite(change.rating) ||
    (change.sigma !== null && (!Number.isFinite(change.sigma) || change.sigma <= 0))
  ) {
    throw new Error("計算後のレートが正しくありません");
  }
  return change;
}
