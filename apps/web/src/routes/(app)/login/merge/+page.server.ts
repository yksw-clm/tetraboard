import { redirect } from "@sveltejs/kit";
import { env } from "cloudflare:workers";
import { canMerge } from "#lib/server/auth/merge.ts";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ request, locals }) => {
  if (!(await canMerge(env.DB, request, locals.session, Date.now()))) redirect(303, "/");
};
