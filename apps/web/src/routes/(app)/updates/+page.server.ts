import { env } from "cloudflare:workers";
import { error } from "@sveltejs/kit";
import { publishedAnnouncements } from "#lib/server/announcements/reads.ts";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ url, setHeaders }) => {
  setHeaders({ "X-Robots-Tag": "noindex" });
  const page = url.searchParams.get("page") ?? "1";
  if (!/^[1-9][0-9]{0,5}$/.test(page)) error(404);

  const current = Number(page);
  const { items, hasNext } = await publishedAnnouncements(env.DB, 20, current);
  if (current > 1 && items.length === 0) error(404);
  return {
    current,
    items: items.map(({ id, title, kind, date }) => ({ id, title, kind, date })),
    hasNext,
  };
};
