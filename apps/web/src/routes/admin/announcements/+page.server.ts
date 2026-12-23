import { env } from "cloudflare:workers";
import { error } from "@sveltejs/kit";
import { listAnnouncements } from "#lib/server/admin/announcements.ts";
import type { PageServerLoad } from "./$types";

export const load = (async ({ locals, url }) => {
  if (!locals.admin) error(404, "Not Found");
  const requested = url.searchParams.get("page") ?? "";
  const number = Number(requested);
  const page = /^[1-9][0-9]*$/.test(requested) && Number.isSafeInteger(number * 50) ? number : 1;
  return { ...(await listAnnouncements(env.DB, page)), page, now: Date.now() };
}) satisfies PageServerLoad;
