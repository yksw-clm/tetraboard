import { env } from "cloudflare:workers";
import { boardSitemapIndex } from "#lib/server/board/sitemap.ts";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = ({ url }) => boardSitemapIndex(env.DB, url.origin);
