export type RatedStanding =
  | { saved: false }
  | { saved: true; rank: number | null; beforeRank: number | null };
