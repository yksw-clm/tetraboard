import { env } from "cloudflare:workers";
import { error, fail, redirect } from "@sveltejs/kit";
import { feedbackHref, feedbackStatuses } from "#lib/admin/feedback.ts";
import { parseFeedbackKind } from "#lib/feedback/kinds.ts";
import {
  checkFeedback,
  feedbackDetail,
  listFeedback,
  ratingSummary,
} from "#lib/server/admin/feedback.ts";
import type { Actions, PageServerLoad } from "./$types";

function filters(url: URL) {
  const kind = parseFeedbackKind(url.searchParams.get("kind"));
  const value = url.searchParams.get("stars");
  const stars = kind === "rating" && value && /^[1-5]$/.test(value) ? Number(value) : undefined;
  return { kind, stars };
}

export const load = (async ({ url, locals }) => {
  if (!locals.admin) error(404, "Not Found");
  const status =
    feedbackStatuses.find((value) => value === url.searchParams.get("status")) ?? "new";
  const { kind, stars } = filters(url);
  const id = url.searchParams.get("id");
  const now = Date.now();
  const [list, detail, summary] = await Promise.all([
    listFeedback(env.DB, status, kind, now, stars),
    id ? feedbackDetail(env.DB, status, id, now) : null,
    kind === "rating" ? ratingSummary(env.DB, now) : null,
  ]);
  return {
    status,
    kind,
    stars,
    summary,
    list,
    selected:
      detail && (!kind || detail.kind === kind) && (!stars || detail.rating === stars)
        ? detail
        : null,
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
    const { kind, stars } = filters(url);
    redirect(303, feedbackHref("checked", kind, id, stars));
  },
} satisfies Actions;
