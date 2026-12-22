import { env } from "cloudflare:workers";
import { error, redirect } from "@sveltejs/kit";
import { userTabs, usersHref, type UserTab } from "#lib/admin/presentation.ts";
import { findAdminUser } from "#lib/server/admin/user-detail.ts";
import type { PageServerLoad } from "./$types";

export const load = (async ({ url, params, locals }) => {
  if (!locals.admin) error(404, "Not Found");
  const from = url.searchParams.get("from") ?? "";
  const requestedTab = url.searchParams.get("tab") ?? "";
  const tab = Object.hasOwn(userTabs, requestedTab) ? (requestedTab as UserTab) : "matches";
  const user = await findAdminUser(
    env.DB,
    params.id,
    tab,
    url.searchParams.get("before") ?? "",
    Date.now(),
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
  return { user, from, merged: arrivedFromMerge ? merged : null };
}) satisfies PageServerLoad;
