import { error } from "@sveltejs/kit";
import { env } from "cloudflare:workers";
import { boardSitemapPage } from "#lib/server/board/sitemap.ts";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = async ({ url, params }) => {
  const response = await boardSitemapPage(env.DB, url.origin, params.page, Date.now());
  if (!response) error(404);
  return response;
};
