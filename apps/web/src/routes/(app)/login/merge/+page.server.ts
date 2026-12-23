import { redirect } from "@sveltejs/kit";
import { env } from "cloudflare:workers";
import { roomReturnTo } from "#lib/server/auth/flow.ts";
import { canMerge } from "#lib/server/auth/merge.ts";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ request, locals, url }) => {
  if (!(await canMerge(env.DB, request, locals.session, Date.now()))) redirect(303, "/");
  // ルームの結果から来たときだけ、確かめのあとにそのルームへ戻す。ほかの戻り先は受けない。
  return { returnTo: roomReturnTo(url.searchParams.get("returnTo")) ?? "/" };
};
