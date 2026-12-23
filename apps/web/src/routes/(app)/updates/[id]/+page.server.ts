import { env } from "cloudflare:workers";
import { error } from "@sveltejs/kit";
import { publishedAnnouncement } from "#lib/server/announcements/reads.ts";
import type { PageServerLoad } from "./$types";

const segmenter = new Intl.Segmenter("ja", { granularity: "grapheme" });

export const load: PageServerLoad = async ({ params, setHeaders }) => {
  setHeaders({ "X-Robots-Tag": "noindex" });
  const announcement = await publishedAnnouncement(env.DB, params.id);
  if (!announcement) error(404);

  const { title, body, kind, date } = announcement;
  const text = body.replace(/\s+/g, " ").trim();
  const description = Array.from(segmenter.segment(text), ({ segment }) => segment)
    .slice(0, 100)
    .join("");
  return { item: { title, body, kind, date }, description };
};
