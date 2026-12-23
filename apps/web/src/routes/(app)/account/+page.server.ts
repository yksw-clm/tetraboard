import { env } from "cloudflare:workers";
import { summarizeHandleChange, type HandleChange } from "#lib/profile/handle-quota.ts";
import { emptyMypage, readMypage } from "#lib/server/account/mypage.ts";
import { readHandleClaims } from "#lib/server/profile/handle-quota.ts";
import { imageSwitch } from "#lib/server/images/switch.ts";
import type { MypageData } from "#lib/mypage/records.ts";
import { statsAccess } from "#lib/mypage/stats-access.ts";
import { isPremium } from "#lib/server/premium/entitlement.ts";
import { premiumOffered } from "#lib/server/premium/offer.ts";
import { readCover } from "#lib/server/profile/cover.ts";
import type { PageServerLoad } from "./$types";

type AccountPage = {
  mypage: MypageData;
  now: number;
  cover: string | null;
  avatarUploads: "open" | "closed";
  handleChange?: HandleChange;
  statsEntry?: boolean;
};

export const load = (async ({ locals, parent }): Promise<AccountPage> => {
  const now = Date.now();
  if (!locals.session)
    return { mypage: emptyMypage, now, cover: null, avatarUploads: "closed" as const };
  const [mypage, handleChange, uploadsOpen, cover] = await Promise.all([
    readMypage(env.DB, locals.session.accountId, { premium: true }),
    parent().then(async ({ account }) => {
      if (account.state !== "member") return undefined;
      const claims = await readHandleClaims(env.DB, account.id);
      return summarizeHandleChange(claims, account.profile.handle, now);
    }),
    env.AVATAR_UPLOADS === "open" && imageSwitch(env.DB).then(({ state }) => state === "open"),
    readCover(env.DB, locals.session.accountId, now),
  ]);
  const avatarUploads = uploadsOpen ? ("open" as const) : ("closed" as const);
  const { premiumUntil, ...records } = mypage;
  const statsEntry =
    statsAccess(isPremium(premiumUntil ?? null, now), premiumOffered(env)) !== "hidden";
  const result = { mypage: records, now, cover, avatarUploads, statsEntry };
  return handleChange ? { ...result, handleChange } : result;
}) satisfies PageServerLoad;
