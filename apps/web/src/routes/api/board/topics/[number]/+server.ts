import { env } from "cloudflare:workers";
import { topicResponse } from "#lib/server/board/http.ts";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = ({ url, params, locals }) =>
  topicResponse(url, params.number, locals.session, { db: env.DB });
