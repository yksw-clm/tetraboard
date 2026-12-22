import { env } from "cloudflare:workers";
import { summarizeHandleChange } from "#lib/profile/handle-quota.ts";
import { emptyMypage, readMypage } from "#lib/server/account/mypage.ts";
import { readHandleClaims } from "#lib/server/profile/handle-quota.ts";
import { imageSwitch } from "#lib/server/images/switch.ts";
import type { PageServerLoad } from "./$types";

export const load = (async ({ locals, parent }) => {
  const now = Date.now();
  if (!locals.session) return { mypage: emptyMypage, now, avatarUploads: "closed" as const };
  const [mypage, handleChange, uploadsOpen] = await Promise.all([
    readMypage(env.DB, locals.session.accountId),
    parent().then(async ({ account }) => {
      if (account.state !== "member") return undefined;
      const claims = await readHandleClaims(env.DB, account.id);
      return summarizeHandleChange(claims, account.profile.handle, now);
    }),
    env.AVATAR_UPLOADS === "open" && imageSwitch(env.DB).then(({ state }) => state === "open"),
  ]);
  const avatarUploads = uploadsOpen ? ("open" as const) : ("closed" as const);
  return handleChange
    ? { mypage, now, handleChange, avatarUploads }
    : { mypage, now, avatarUploads };
}) satisfies PageServerLoad;
