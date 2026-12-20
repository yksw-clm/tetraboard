import { redirect } from "@sveltejs/kit";
import { safeReturnTo } from "#lib/server/auth/flow.ts";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ parent, url }) => {
  const { account } = await parent();
  const error = url.searchParams.get("error");
  // ログイン中に別の手段で戻ったときは、断った理由を見せる（ADR 0029 決定 4）。
  if (account.state === "member" && error !== "signed_in") redirect(303, "/");
  return {
    error,
    returnTo: safeReturnTo(url.searchParams.get("returnTo")),
  };
};
