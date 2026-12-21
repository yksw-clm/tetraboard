import { env } from "cloudflare:workers";
import { error, fail, redirect } from "@sveltejs/kit";
import { feedbackHref, feedbackStatuses } from "#lib/admin/feedback.ts";
import { parseFeedbackKind } from "#lib/feedback/kinds.ts";
import { checkFeedback, feedbackDetail, listFeedback } from "#lib/server/admin/feedback.ts";
import type { Actions, PageServerLoad } from "./$types";

export const load = (async ({ url, locals }) => {
  if (!locals.admin) error(404, "Not Found");
  const status =
    feedbackStatuses.find((value) => value === url.searchParams.get("status")) ?? "new";
  const kind = parseFeedbackKind(url.searchParams.get("kind"));
  const id = url.searchParams.get("id");
  const now = Date.now();
  const [list, detail] = await Promise.all([
    listFeedback(env.DB, status, kind, now),
    id ? feedbackDetail(env.DB, status, id, now) : null,
  ]);
  return {
    status,
    kind,
    list,
    selected: detail && (!kind || detail.kind === kind) ? detail : null,
  };
}) satisfies PageServerLoad;

export const actions = {
  check: async ({ request, locals, url }) => {
    if (!locals.admin) error(404, "Not Found");
    const form = await request.formData();
    const id = form.get("id");
    if (typeof id !== "string" || !id)
      return fail(400, { message: "フィードバックを選んでください。" });
    const result = await checkFeedback(env.DB, id, locals.admin, Date.now());
    if (result === "already_checked") return fail(409, { message: "すでに確認済みです。" });
    if (result === "not_found") return fail(404, { message: "フィードバックが見つかりません。" });
    redirect(303, feedbackHref("checked", parseFeedbackKind(url.searchParams.get("kind")), id));
  },
} satisfies Actions;
