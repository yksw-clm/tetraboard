import { env } from "cloudflare:workers";
import { error, fail, redirect } from "@sveltejs/kit";
import {
  cancelTournament,
  listAdminTournaments,
  parseTournamentView,
} from "#lib/server/admin/tournaments.ts";
import type { Actions, PageServerLoad } from "./$types";

function positiveNumber(value: string | null): number | undefined {
  if (value === null || !/^[1-9][0-9]*$/.test(value)) return undefined;
  const number = Number(value);
  return Number.isSafeInteger(number) ? number : undefined;
}

export const load = (async ({ locals, url }) => {
  if (!locals.admin) error(404, "Not Found");
  const view = parseTournamentView(url.searchParams.get("view"));
  const requested = positiveNumber(url.searchParams.get("page")) ?? 1;
  const page = Number.isSafeInteger(requested * 50) ? requested : 1;
  return {
    ...(await listAdminTournaments(env.DB, view, page, Date.now())),
    view,
    page,
    creationOpen: env.WEEKLY_TOURNAMENTS === "open",
    created: positiveNumber(url.searchParams.get("created")),
    cancelled: positiveNumber(url.searchParams.get("cancelled")),
  };
}) satisfies PageServerLoad;

export const actions = {
  cancel: async ({ locals, request }) => {
    if (!locals.admin) error(404, "Not Found");
    const id = (await request.formData()).get("id");
    if (typeof id !== "string" || !id) return fail(404, { message: "大会が見つかりません。" });
    const result = await cancelTournament(env.DB, id, locals.admin, Date.now());
    switch (result.status) {
      case "cancelled":
        redirect(303, `?view=cancelled&cancelled=${result.number}`);
      case "not_found":
        return fail(404, { message: "大会が見つかりません。" });
      case "already_cancelled":
        return fail(409, { message: "この大会はすでに中止されています。" });
      case "started":
        return fail(409, { message: "この大会はすでに始まっています。" });
    }
  },
} satisfies Actions;
