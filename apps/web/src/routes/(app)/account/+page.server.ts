import { env } from "cloudflare:workers";
import { emptyMypage, readMypage } from "#lib/server/account/mypage.ts";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ locals }) => ({
  mypage: locals.session ? await readMypage(env.DB, locals.session.accountId) : emptyMypage,
  now: Date.now(),
});
