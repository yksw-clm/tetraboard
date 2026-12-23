import { env } from "cloudflare:workers";
import { redirect } from "@sveltejs/kit";
import { readTactics } from "#lib/server/account/tactics.ts";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ locals }) => {
  if (!locals.session) redirect(303, "/account");
  return { records: await readTactics(env.DB, locals.session.accountId) };
};
