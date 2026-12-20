import { env } from "cloudflare:workers";
import { discardGuest, mergeGuest } from "#lib/server/auth/merge.ts";
import type { RequestHandler } from "./$types";

export const POST: RequestHandler = ({ request, locals }) =>
  mergeGuest(env.DB, request, locals.session, Date.now());
export const DELETE: RequestHandler = ({ request }) => discardGuest(env.DB, request);
