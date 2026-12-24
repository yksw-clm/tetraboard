import { env } from "cloudflare:workers";
import { readTournaments } from "#lib/server/tournaments/reads.ts";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = ({ url, setHeaders, depends }) => {
  depends("tournament:list");
  setHeaders({ "X-Robots-Tag": "noindex" });
  return readTournaments(env.DB, url.searchParams, Date.now());
};
