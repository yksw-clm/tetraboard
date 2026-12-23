import { env } from "cloudflare:workers";
import { createTopicResponse, listTopicsResponse } from "#lib/server/board/http.ts";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = ({ url, locals }) =>
  listTopicsResponse(url, locals.session, { db: env.DB, now: Date.now });

export const POST: RequestHandler = ({ request, url, locals }) =>
  createTopicResponse(request, url, locals.session, {
    db: env.DB,
    now: Date.now,
    newId: () => crypto.randomUUID(),
  });
