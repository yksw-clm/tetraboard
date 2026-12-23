import { env } from "cloudflare:workers";
import { redirect } from "@sveltejs/kit";
import { entryClosesAt, tournamentStatus } from "@tetraboard/tournament";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = async ({ params, setHeaders }) => {
  setHeaders({ "Cache-Control": "no-store" });
  const tournament = await env.DB.prepare(
    `SELECT number, starts_at AS startsAt, ends_at AS endsAt,
      cancelled_at AS cancelledAt, finalized_at AS finalizedAt
      FROM tournaments WHERE id = ?`,
  )
    .bind(params.tournamentId)
    .first<{
      number: number | null;
      startsAt: number;
      endsAt: number;
      cancelledAt: number | null;
      finalizedAt: number | null;
    }>();
  if (!tournament?.number) redirect(303, "/tournaments");

  const now = Date.now();
  const play =
    tournamentStatus(tournament, now) === "running" &&
    now < entryClosesAt(tournament.startsAt, tournament.endsAt);
  redirect(303, `/tournaments/${tournament.number}${play ? "?play=1" : ""}`);
};
