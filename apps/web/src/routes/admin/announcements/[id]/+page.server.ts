import { env } from "cloudflare:workers";
import { error, fail, redirect } from "@sveltejs/kit";
import {
  adminAnnouncement,
  announcementFormValues,
  parseAnnouncementForm,
  updateAnnouncement,
} from "#lib/server/admin/announcements.ts";
import type { Actions, PageServerLoad } from "./$types";

export const load = (async ({ locals, params, url }) => {
  if (!locals.admin) error(404, "Not Found");
  const item = await adminAnnouncement(env.DB, params.id);
  if (!item) error(404, "Not Found");
  const now = Date.now();
  return {
    item,
    values: announcementFormValues(now, item),
    now,
    saved: url.searchParams.get("saved") === "1",
  };
}) satisfies PageServerLoad;

export const actions = {
  save: async ({ locals, params, request }) => {
    if (!locals.admin) error(404, "Not Found");
    const item = await adminAnnouncement(env.DB, params.id);
    if (!item) error(404, "Not Found");
    const form = await request.formData();
    const now = Date.now();
    const { values, errors, input } = parseAnnouncementForm(form, now, item.lobby_until);
    const rawVersion = form.get("version");
    const version = Number(rawVersion);
    if (
      typeof rawVersion !== "string" ||
      !/^[1-9][0-9]*$/.test(rawVersion) ||
      !Number.isSafeInteger(version)
    ) {
      return fail(400, {
        values,
        errors,
        now,
        version: item.version,
        message: "保存の情報が正しくありません。内容を見直して、もう一度保存してください。",
      });
    }
    if (!input) {
      if (version !== item.version) return conflict(item, values, now);
      return fail(400, { values, errors, now, version });
    }
    const result = await updateAnnouncement(env.DB, item.id, version, input, locals.admin, now);
    if (result.status === "not_found") error(404, "Not Found");
    if (result.status === "conflict") return conflict(result.latest, values, now);
    redirect(303, `/admin/announcements/${item.id}?saved=1`);
  },
} satisfies Actions;

function conflict(
  latest: NonNullable<Awaited<ReturnType<typeof adminAnnouncement>>>,
  values: ReturnType<typeof parseAnnouncementForm>["values"],
  now: number,
) {
  return fail(409, {
    values,
    now,
    latest,
    version: latest.version,
    message:
      "ほかの管理者が先に保存しました。右の「いま保存されている内容」と見比べてから、もう一度保存してください。",
  });
}
