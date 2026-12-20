import { env } from "cloudflare:workers";
import { getAccount } from "#lib/server/account/account.ts";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = async ({ locals }) => {
  const account = await getAccount(env.DB, locals.session);
  return Response.json(
    {
      account:
        account.state === "none"
          ? null
          : { id: account.id, providers: account.state === "member" ? account.providers : [] },
    },
    { headers: { "Cache-Control": "no-store" } },
  );
};
