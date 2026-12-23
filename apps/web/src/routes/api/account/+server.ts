import { env } from "cloudflare:workers";
import { readCookie, setCookie } from "#lib/server/account/cookie.ts";
import { deleteAccount } from "#lib/server/account/deletion.ts";
import { stopPremiumBeforeDeletion } from "#lib/server/premium/deletion.ts";
import { hashSessionToken, isSessionToken } from "#lib/server/account/session.ts";
import { allowsOrigin } from "#lib/server/origin.ts";
import { readBody } from "#lib/server/read-body.ts";
import type { RequestHandler } from "./$types";

function failure(code: string, status: number) {
  return Response.json({ error: { code } }, { status });
}

export const DELETE: RequestHandler = async ({ locals, request, url }) => {
  if (!allowsOrigin(request, url)) return failure("forbidden", 403);
  const token = readCookie(request, "session");
  if (!locals.session || !isSessionToken(token)) return failure("unauthorized", 401);
  if (locals.session.suspension) return failure("account_suspended", 409);
  if ((await readBody(request, false))?.confirm !== "退会する") {
    return failure("invalid_confirmation", 400);
  }

  const hash = await hashSessionToken(token);
  const { accountId } = locals.session;
  const result = await deleteAccount(
    env.DB,
    env.GAME_ROOM,
    accountId,
    hash,
    Date.now(),
    env.IMAGE_BUCKET,
    () => stopPremiumBeforeDeletion({ db: env.DB, env, accountId }),
  );
  if (result === "unauthorized") return failure(result, 401);
  if (result === "in_room") return failure(result, 409);
  if (result === "premium_failed") return failure("premium_unavailable", 503);

  const headers = new Headers({ "Cache-Control": "no-store" });
  headers.append("Set-Cookie", setCookie(request, "session", "", 0));
  headers.append("Set-Cookie", setCookie(request, "guest-merge", "", 0));
  return new Response(null, { status: 204, headers });
};
