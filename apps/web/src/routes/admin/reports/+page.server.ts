import {
  boardReportAuthor,
  moderateBoardBan,
  readAdminBoardBan,
} from "#lib/server/admin/board-bans.ts";
import { deleteBoardPost } from "#lib/server/admin/board-posts.ts";
import { avatarKind, coverKind, imageKinds } from "#lib/images/kinds.ts";
import { env, waitUntil } from "cloudflare:workers";
import { logError } from "@tetraboard/error-log";
import { sweepImages } from "#lib/server/images/sweep.ts";
import { error, fail, redirect } from "@sveltejs/kit";
import { reportStatuses, reportsHref } from "#lib/admin/presentation.ts";
import { parseReportNote } from "#lib/report/reasons.ts";
import { isRoomId } from "#lib/server/room/room-id.ts";
import {
  type Action,
  hideChatMessage,
  listReports,
  moderateReports,
  parseReportTarget,
  reportDetails,
} from "#lib/server/admin/reports.ts";
import { adminAccountIds } from "#lib/server/admin/auth.ts";
import {
  moderateSuspension,
  readAdminSuspension,
  readSuspensionSeats,
  reportSuspensionAccount,
} from "#lib/server/admin/suspensions.ts";
import { loadPlayers } from "#lib/server/profile/players.ts";
import type { Actions, PageServerLoad, RequestEvent } from "./$types";

export const load: PageServerLoad = async ({ url, locals }) => {
  if (!locals.admin) error(404, "Not Found");
  const status = reportStatuses.find((value) => value === url.searchParams.get("status")) ?? "open";
  const target = parseReportTarget(url.searchParams.get("target"));
  const now = Date.now();
  const [list, selected] = await Promise.all([
    listReports(env.DB, status, now),
    target ? reportDetails(env.DB, env.GAME_ROOM, status, target, now) : null,
  ]);
  const id =
    selected && target && status !== "dismissed"
      ? await reportSuspensionAccount(env.DB, target, now, status === "open")
      : null;
  const state = id
    ? await readAdminSuspension(env.DB, id, now, {
        adminId: locals.admin,
        admins: adminAccountIds(env.ADMIN_ACCOUNT_IDS),
      })
    : null;
  const player =
    id && state && !state.blocked ? (await loadPlayers(env.DB, [id])).get(id) : undefined;
  const suspension =
    id && state && player
      ? {
          id,
          state,
          name: player.name,
          handle: player.handle,
          seats: await readSuspensionSeats(env.DB, id),
        }
      : null;
  const boardAuthor = selected?.boardAuthorId;
  const boardState =
    boardAuthor && status !== "dismissed"
      ? await readAdminBoardBan(env.DB, boardAuthor, now, {
          adminId: locals.admin,
          admins: adminAccountIds(env.ADMIN_ACCOUNT_IDS),
        })
      : null;
  const boardPlayer =
    boardAuthor && boardState && !boardState.blocked
      ? (await loadPlayers(env.DB, [boardAuthor])).get(boardAuthor)
      : undefined;
  const boardBan =
    boardAuthor && boardState && boardPlayer
      ? { id: boardAuthor, state: boardState, name: boardPlayer.name, handle: boardPlayer.handle }
      : null;
  return { status, list, selected, suspension, boardBan };
};

function handleAction(action: Action) {
  const imageKind = imageKinds.find((kind) => kind.resetAction === action);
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
      ((action === "reset_display_name" || action === "reset_profile_message" || imageKind) &&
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
    if (imageKind) {
      waitUntil(
        sweepImages(imageKind, env.DB, env.IMAGE_BUCKET, now).catch(() => {
          logError("background_failed", { entry: `${imageKind.name}_sweep` });
        }),
      );
    }
    redirect(
      303,
      reportsHref(action === "dismiss" ? "dismissed" : "resolved", target.kind, target.id),
    );
  };
}

function handleSuspension(action: "suspend" | "unsuspend") {
  return async ({ request, locals }: RequestEvent) => {
    if (!locals.admin) error(404, "Not Found");
    const form = await request.formData();
    const value = form.get("target");
    const target = parseReportTarget(typeof value === "string" ? value : null);
    if (!target || (target.kind !== "chat_message" && target.kind !== "account"))
      return fail(400, { message: "通報の対象を選んでください。" });
    const now = Date.now();
    const id = await reportSuspensionAccount(env.DB, target, now, action === "suspend");
    if (!id || form.get("accountId") !== id)
      return fail(409, { message: "通報の対象をもう一度確かめてください。" });
    const result = await moderateSuspension(
      env.DB,
      { rooms: env.GAME_ROOM, queues: env.MATCH_QUEUE },
      {
        id,
        adminId: locals.admin,
        admins: adminAccountIds(env.ADMIN_ACCOUNT_IDS),
        action,
        form,
        now,
        report: target,
      },
    );
    if (result && "status" in result) return result;
    const destination = reportsHref("resolved", target.kind, target.id);
    redirect(303, result?.seatRemovalFailed ? destination + "&seatRemovalFailed=1" : destination);
  };
}

function handleChatMessage(hidden: boolean) {
  return async ({ request, locals, url }: RequestEvent) => {
    if (!locals.admin) error(404, "Not Found");
    const form = await request.formData();
    const value = form.get("target");
    const target = parseReportTarget(typeof value === "string" ? value : null);
    if (target?.kind !== "chat_message")
      return fail(400, { message: "通報の対象を選んでください。" });
    const memo = parseReportNote(form.get("memo") ?? undefined, 500);
    if (memo === undefined)
      return fail(400, {
        message: "運営メモは改行以外の制御文字を使わず、500 文字以内で入力してください。",
      });

    const result = await hideChatMessage(env.DB, env.GAME_ROOM, {
      target,
      adminId: locals.admin,
      hidden,
      memo,
      now: Date.now(),
    });
    switch (result) {
      case "handled": {
        const status =
          reportStatuses.find((option) => option === url.searchParams.get("status")) ?? "open";
        redirect(303, reportsHref(hidden ? "resolved" : status, target.kind, target.id));
      }
      case "room_gone":
        return fail(404, { message: "ルームはもうありません。対応済みか却下にしてください。" });
      case "message_gone":
        return fail(404, {
          message: "発言はもうルームにありません。対応済みか却下にしてください。",
        });
      case "not_found":
        return fail(400, { message: "通報の対象を選んでください。" });
      case "failed":
        return fail(500, {
          message: hidden ? "発言を伏せられませんでした。" : "伏せるのをやめられませんでした。",
        });
    }
  };
}

export const actions = {
  hideChatMessage: handleChatMessage(true),
  unhideChatMessage: handleChatMessage(false),
  deleteBoardPost: async ({ request, locals }) => {
    if (!locals.admin) error(404, "Not Found");
    const form = await request.formData();
    const value = form.get("target");
    const target = parseReportTarget(typeof value === "string" ? value : null);
    if (target?.kind !== "board_post")
      return fail(400, { message: "通報の対象を選んでください。" });
    const memo = parseReportNote(form.get("memo") ?? undefined, 500);
    if (memo === undefined)
      return fail(400, {
        message: "運営メモは改行以外の制御文字を使わず、500 文字以内で入力してください。",
      });
    const now = Date.now();
    if (!(await boardReportAuthor(env.DB, target.id, now)))
      return fail(400, { message: "通報の対象を選んでください。" });
    const deleted = await deleteBoardPost(env.DB, {
      id: target.id,
      adminId: locals.admin,
      memo,
      now,
    });
    if (!deleted) return fail(409, { message: "もう消えています。対応済みか却下にしてください。" });
    redirect(303, reportsHref("resolved", target.kind, target.id));
  },
  boardBan: async ({ request, locals }) => {
    if (!locals.admin) error(404, "Not Found");
    const form = await request.formData();
    const value = form.get("target");
    const target = parseReportTarget(typeof value === "string" ? value : null);
    if (target?.kind !== "board_post")
      return fail(400, { message: "通報の対象を選んでください。" });
    const now = Date.now();
    const id = await boardReportAuthor(env.DB, target.id, now);
    if (!id || form.get("accountId") !== id)
      return fail(409, { message: "通報の対象をもう一度確かめてください。" });
    const result = await moderateBoardBan(env.DB, {
      id,
      adminId: locals.admin,
      admins: adminAccountIds(env.ADMIN_ACCOUNT_IDS),
      action: "boardBan",
      form,
      now,
      report: { kind: target.kind, id: target.id },
    });
    if (result) return result;
    redirect(303, reportsHref("resolved", target.kind, target.id));
  },
  suspend: handleSuspension("suspend"),
  unsuspend: handleSuspension("unsuspend"),
  resolve: handleAction("resolve"),
  dismiss: handleAction("dismiss"),
  resetPlayer: handleAction("reset_display_name"),
  resetMessage: handleAction("reset_profile_message"),
  resetAvatar: handleAction(avatarKind.resetAction),
  resetCover: handleAction(coverKind.resetAction),
  reset: handleAction("reset_room_name"),
} satisfies Actions;
