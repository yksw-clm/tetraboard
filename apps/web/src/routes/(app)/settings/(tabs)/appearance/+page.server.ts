import { env } from "cloudflare:workers";
import { readAppearance } from "#lib/server/appearance/read.ts";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = ({ locals: { session } }) =>
  readAppearance(env.DB, session?.accountId ?? null);
