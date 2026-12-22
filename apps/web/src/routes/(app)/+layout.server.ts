import { env } from "cloudflare:workers";
import { getAccount } from "#lib/server/account/account.ts";
import { loginProviders } from "#lib/server/auth/providers.ts";
import type { LayoutServerLoad } from "./$types";

export const load: LayoutServerLoad = async ({ locals, setHeaders }) => {
  setHeaders({ "Cache-Control": "no-store" });
  return {
    suspension: locals.session?.suspension ?? null,
    account: await getAccount(env.DB, locals.session),
    availableProviders: loginProviders(env).map(({ id }) => id),
  };
};
