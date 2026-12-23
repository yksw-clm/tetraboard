import { env } from "cloudflare:workers";
import { error, fail, redirect } from "@sveltejs/kit";
import { gameName } from "#lib/admin/presentation.ts";
import {
  TOURNAMENT_CREATION_CLOSED,
  parseTournamentForm,
  tournamentTimeRange,
} from "#lib/admin/tournament-input.ts";
import { createSpecialTournament } from "#lib/server/admin/tournaments.ts";
import type { Actions, PageServerLoad } from "./$types";

export const load = (({ locals }) => {
  if (!locals.admin) error(404, "Not Found");
  return { creationOpen: env.WEEKLY_TOURNAMENTS === "open" };
}) satisfies PageServerLoad;

export const actions = {
  create: async ({ locals, request }) => {
    if (!locals.admin) error(404, "Not Found");
    if (env.WEEKLY_TOURNAMENTS !== "open") {
      return fail(400, { message: TOURNAMENT_CREATION_CLOSED });
    }
    const form = await request.formData();
    const now = Date.now();
    const { values, errors, input } = parseTournamentForm(form, now);
    if (!input) return fail(400, { values, errors });
    const result = await createSpecialTournament(env.DB, input, locals.admin, now);
    if (result.status === "overlap") {
      const { number, gameId, startsAt, endsAt } = result.conflict;
      return fail(409, {
        values,
        message: `第 ${number} 回（${gameName(gameId)}、${tournamentTimeRange(startsAt, endsAt)}）と時間が重なります。`,
      });
    }
    if (result.status === "weekly_slot") {
      const { startsAt, endsAt } = result.slot;
      return fail(409, {
        values,
        message: `毎週の回（${tournamentTimeRange(startsAt, endsAt)}）と時間が重なります。この毎週の回はまだ作られていません（14 日前に作られます）。代わりの回にするときは、作られてから中止し、そのあとで足してください。`,
      });
    }
    redirect(303, `/admin/tournaments?created=${result.number}`);
  },
} satisfies Actions;
