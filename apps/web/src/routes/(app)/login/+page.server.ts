import { isProviderId } from "#lib/auth.ts";
import { redirect } from "@sveltejs/kit";
import { safeReturnTo } from "#lib/server/auth/flow.ts";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ parent, url }) => {
  const { account } = await parent();
  const error = url.searchParams.get("error");
  const provider = url.searchParams.get("provider");
  // ログイン中に、足すための手続きの Cookie が切れてから戻ったときは、設定の行の下に出す（ADR 0185）。
  if (
    account.state === "member" &&
    error !== null &&
    error !== "signed_in" &&
    isProviderId(provider)
  ) {
    redirect(
      303,
      `/settings/account?link=${error === "cancelled" ? "cancelled" : "expired"}&provider=${provider}`,
    );
  }
  // ログイン中に別の手段で戻ったときは、断った理由を見せる（ADR 0029 決定 4）。
  if (account.state === "member" && error !== "signed_in") redirect(303, "/");
  return {
    error,
    provider: isProviderId(provider) ? provider : null,
    returnTo: safeReturnTo(url.searchParams.get("returnTo")),
  };
};
