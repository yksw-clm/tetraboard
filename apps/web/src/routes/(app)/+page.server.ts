import { env } from "cloudflare:workers";
import { readPreviousMatch } from "#lib/server/lobby/previous-match.ts";
import { parseSavedSettings } from "#lib/server/lobby/rules.ts";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ locals }) => ({
  previous:
    locals.session === null
      ? null
      : await readPreviousMatch(env.DB, locals.session.accountId, parseSavedSettings),
});
