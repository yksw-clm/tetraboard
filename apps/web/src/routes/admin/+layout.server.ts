import { env } from "cloudflare:workers";
import { error } from "@sveltejs/kit";
import { newFeedbackCount } from "#lib/server/admin/feedback.ts";
import { openTargetCount } from "#lib/server/admin/reports.ts";
import type { LayoutServerLoad } from "./$types";

export const trailingSlash = "ignore";

export const load: LayoutServerLoad = async ({ locals }) => {
  if (!locals.admin) error(404, "Not Found");
  const now = Date.now();
  const [openCount, feedbackCount] = await Promise.all([
    openTargetCount(env.DB, now),
    newFeedbackCount(env.DB, now),
  ]);
  return {
    openCount,
    newFeedbackCount: feedbackCount,
    testErrorEnabled: env.DEPLOY_ENV === "staging",
  };
};
