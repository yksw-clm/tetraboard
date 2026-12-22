import { env, waitUntil } from "cloudflare:workers";
import { logError } from "@tetraboard/error-log";
import { sweepAvatarImages } from "#lib/server/images/sweep.ts";
import { error, fail, redirect } from "@sveltejs/kit";
import { reportStatuses, reportsHref } from "#lib/admin/presentation.ts";
import { parseReportNote } from "#lib/report/reasons.ts";
import { isRoomId } from "#lib/server/room/room-id.ts";
import {
  type Action,
  listReports,
  moderateReports,
  parseReportTarget,
  reportDetails,
} from "#lib/server/admin/reports.ts";
import type { Actions, PageServerLoad, RequestEvent } from "./$types";

export const load: PageServerLoad = async ({ url, locals }) => {
  if (!locals.admin) error(404, "Not Found");
  const status = reportStatuses.find((value) => value === url.searchParams.get("status")) ?? "open";
  const target = parseReportTarget(url.searchParams.get("target"));
  const now = Date.now();
  const [list, selected] = await Promise.all([
    listReports(env.DB, status, now),
    target ? reportDetails(env.DB, status, target, now) : null,
  ]);
  return { status, list, selected };
};

function handleAction(action: Action) {
  return async ({ request, locals }: RequestEvent) => {
    const adminId = locals.admin;
    if (!adminId) error(404, "Not Found");
    const form = await request.formData();
    const value = form.get("target");
    const target = parseReportTarget(typeof value === "string" ? value : null);
    if (
      !target ||
      (target.kind === "room_name" && !isRoomId(target.id)) ||
      (action === "reset_room_name" && target.kind !== "room_name") ||
      ((action === "reset_display_name" || action === "reset_avatar_image") &&
        target.kind !== "account")
    ) {
      return fail(400, { message: "通報の対象を選んでください。" });
    }
    const memo = parseReportNote(form.get("memo") ?? undefined, 500);
    if (memo === undefined)
      return fail(400, {
        message: "運営メモは改行以外の制御文字を使わず、500 文字以内で入力してください。",
      });

    const now = Date.now();
    const result = await moderateReports(env.DB, env.GAME_ROOM, {
      adminId,
      action,
      target,
      memo,
      now,
    });
    if (result === "already_handled") return fail(409, { message: "すでに対応されています。" });
    if (result === "room_not_found")
      return fail(404, { message: "ルームはもうありません。対応済みか却下にしてください。" });
    if (result === "rename_failed") return fail(500, { message: "ルーム名を戻せませんでした。" });
    if (action === "reset_avatar_image") {
      waitUntil(
        sweepAvatarImages(env.DB, env.IMAGE_BUCKET, now).catch(() => {
          logError("background_failed", { entry: "avatar_sweep" });
        }),
      );
    }
    redirect(
      303,
      reportsHref(action === "dismiss" ? "dismissed" : "resolved", target.kind, target.id),
    );
  };
}

export const actions = {
  resolve: handleAction("resolve"),
  dismiss: handleAction("dismiss"),
  resetPlayer: handleAction("reset_display_name"),
  resetAvatar: handleAction("reset_avatar_image"),
  reset: handleAction("reset_room_name"),
} satisfies Actions;
