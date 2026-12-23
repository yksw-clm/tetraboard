import { env } from "cloudflare:workers";
import { error, redirect } from "@sveltejs/kit";
import { userTabs, usersHref, type UserTab } from "#lib/admin/presentation.ts";
import { findAdminUser } from "#lib/server/admin/user-detail.ts";
import { adminAccountIds } from "#lib/server/admin/auth.ts";
import {
  moderateSuspension,
  readAdminSuspension,
  readSuspensionSeats,
} from "#lib/server/admin/suspensions.ts";
import type { Actions, PageServerLoad, RequestEvent } from "./$types";

export const load = (async ({ url, params, locals }) => {
  if (!locals.admin) error(404, "Not Found");
  const from = url.searchParams.get("from") ?? "";
  const requestedTab = url.searchParams.get("tab") ?? "";
  const tab = Object.hasOwn(userTabs, requestedTab) ? (requestedTab as UserTab) : "matches";
  const now = Date.now();
  const user = await findAdminUser(
    env.DB,
    params.id,
    tab,
    url.searchParams.get("before") ?? "",
    now,
  );
  if (user.kind === "merged") {
    const query = new URLSearchParams({ merged: params.id });
    if (from) query.set("from", from);
    redirect(302, usersHref(user.id) + "?" + query);
  }
  const merged = url.searchParams.get("merged");
  const arrivedFromMerge =
    user.kind === "user" &&
    user.liveDetails?.merges.some(({ source_account_id }) => source_account_id === merged);
  const suspension =
    user.kind === "user" && !user.deleted
      ? await readAdminSuspension(env.DB, user.id, now, {
          adminId: locals.admin,
          admins: adminAccountIds(env.ADMIN_ACCOUNT_IDS),
        })
      : null;
  const seats =
    user.kind === "user" && suspension && !suspension.blocked
      ? await readSuspensionSeats(env.DB, user.id)
      : [];
  return { user, from, merged: arrivedFromMerge ? merged : null, suspension, seats };
}) satisfies PageServerLoad;

function handleSuspension(action: "suspend" | "unsuspend") {
  return async ({ locals, request, params, url }: RequestEvent) => {
    if (!locals.admin) error(404, "Not Found");
    const form = await request.formData();
    const result = await moderateSuspension(
      env.DB,
      { rooms: env.GAME_ROOM, queues: env.MATCH_QUEUE },
      {
        id: params.id,
        adminId: locals.admin,
        admins: adminAccountIds(env.ADMIN_ACCOUNT_IDS),
        action,
        form,
        now: Date.now(),
      },
    );
    if (result && "status" in result) return result;
    const query = new URLSearchParams(url.search);
    query.delete("/" + action);
    query.delete("seatRemovalFailed");
    if (result?.seatRemovalFailed) query.set("seatRemovalFailed", "1");
    redirect(303, url.pathname + (query.size ? "?" + query : ""));
  };
}

export const actions = {
  suspend: handleSuspension("suspend"),
  unsuspend: handleSuspension("unsuspend"),
} satisfies Actions;
