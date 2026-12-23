import { env } from "cloudflare:workers";
import { error, fail, redirect } from "@sveltejs/kit";
import {
  announcementFormValues,
  createAnnouncement,
  parseAnnouncementForm,
} from "#lib/server/admin/announcements.ts";
import type { Actions, PageServerLoad } from "./$types";

export const load = (({ locals }) => {
  if (!locals.admin) error(404, "Not Found");
  const now = Date.now();
  return { values: announcementFormValues(now), now };
}) satisfies PageServerLoad;

export const actions = {
  save: async ({ locals, request }) => {
    if (!locals.admin) error(404, "Not Found");
    const form = await request.formData();
    const now = Date.now();
    const { values, errors, input } = parseAnnouncementForm(form, now);
    if (!input) return fail(400, { values, errors, now });
    const id = await createAnnouncement(env.DB, input, locals.admin, now);
    redirect(303, `/admin/announcements/${id}?saved=1`);
  },
} satisfies Actions;
