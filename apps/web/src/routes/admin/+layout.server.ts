import { env } from "cloudflare:workers";
import { error } from "@sveltejs/kit";
import { openTargetCount } from "#lib/server/admin/reports.ts";
import type { LayoutServerLoad } from "./$types";

export const trailingSlash = "ignore";

export const load: LayoutServerLoad = async ({ locals }) => {
  if (!locals.admin) error(404, "Not Found");
  return { openCount: await openTargetCount(env.DB, Date.now()) };
};
