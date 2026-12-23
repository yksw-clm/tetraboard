export type TournamentStatus = "upcoming" | "running" | "closing" | "finished" | "cancelled";

export function tournamentStatus(
  {
    startsAt,
    endsAt,
    cancelledAt,
    finalizedAt,
  }: {
    startsAt: number;
    endsAt: number;
    cancelledAt: number | null;
    finalizedAt: number | null;
  },
  now: number,
): TournamentStatus {
  if (cancelledAt !== null) return "cancelled";
  if (finalizedAt !== null) return "finished";
  if (now < startsAt) return "upcoming";
  if (now < endsAt) return "running";
  return "closing";
}
