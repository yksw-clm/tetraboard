import { env } from "cloudflare:workers";
import { error } from "@sveltejs/kit";
import { readTournament } from "#lib/server/tournaments/reads.ts";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ params, locals, setHeaders }) => {
  setHeaders({ "X-Robots-Tag": "noindex" });
  const tournament = await readTournament(
    env.DB,
    params.id,
    locals.session?.accountId ?? null,
    Date.now(),
  );
  if (!tournament) error(404);
  return tournament;
};
