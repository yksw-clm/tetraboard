import { env } from "cloudflare:workers";
import { error } from "@sveltejs/kit";
import { parseNumbersView } from "#lib/admin/numbers.ts";
import { readNumbers } from "#lib/server/admin/numbers.ts";
import type { PageServerLoad } from "./$types";

export const load = (async ({ url, locals }) => {
  if (!locals.admin) error(404, "Not Found");
  const usage =
    env.USAGE_SQL && env.USAGE_DATASET ? { sql: env.USAGE_SQL, dataset: env.USAGE_DATASET } : null;
  return {
    view: parseNumbersView(url.searchParams.get("view")),
    numbers: await readNumbers(env.DB, usage, Date.now()),
  };
}) satisfies PageServerLoad;
