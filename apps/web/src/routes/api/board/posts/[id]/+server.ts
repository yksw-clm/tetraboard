import { env } from "cloudflare:workers";
import { deletePostResponse } from "#lib/server/board/http.ts";
import type { RequestHandler } from "./$types";

export const DELETE: RequestHandler = ({ locals, params }) =>
  deletePostResponse(params.id, locals.session, { db: env.DB, now: Date.now });
