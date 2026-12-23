import { matchFilter } from "#lib/records/match-kind.ts";
import { env } from "cloudflare:workers";
import { summarizeHandleChange, type HandleChange } from "#lib/profile/handle-quota.ts";
import { emptyMypage, readMypage } from "#lib/server/account/mypage.ts";
import { readHandleClaims } from "#lib/server/profile/handle-quota.ts";
import { imageSwitch } from "#lib/server/images/switch.ts";
import type { MypageData } from "#lib/mypage/records.ts";
import { premiumEntry } from "#lib/premium/entry.ts";
import { statsAccess } from "#lib/mypage/stats-access.ts";
import { isPremium } from "#lib/server/premium/entitlement.ts";
import { premiumOffered } from "#lib/server/premium/offer.ts";
import { hasSelectedCover, readCover } from "#lib/server/profile/cover.ts";
import type { ProfileDetails } from "#lib/profile/details.ts";
import { readProfileDetails } from "#lib/server/profile/details.ts";
import type { PageServerLoad } from "./$types";

import { readTactics } from "#lib/server/account/tactics.ts";
import type { TacticId } from "@tetraboard/four-shogi/tactics-table";

type AccountPage = {
  mypage: MypageData;
  now: number;
  cover: string | null;
  coverUploads: "open" | "closed";
  premium: boolean;
  coverEntry: boolean;
  hasSelectedCover: boolean;
  avatarUploads: "open" | "closed";
  handleChange?: HandleChange;
  details?: ProfileDetails;
  usedTactics?: TacticId[];
  statsEntry?: boolean;
};

export const load = (async ({ locals, parent, url }): Promise<AccountPage> => {
  const now = Date.now();
  if (!locals.session)
    return {
      mypage: emptyMypage,
      now,
      cover: null,
      avatarUploads: "closed",
      coverUploads: "closed",
      premium: false,
      coverEntry: false,
      hasSelectedCover: false,
    };
  const [mypage, profileSettings, uploadsOpen, cover, selectedCover, tactics] = await Promise.all([
    readMypage(env.DB, locals.session.accountId, {
      premium: true,
      filter: matchFilter(url.searchParams),
    }),
    parent().then(async ({ account }) => {
      if (account.state !== "member") return undefined;
      const [claims, details] = await Promise.all([
        readHandleClaims(env.DB, account.id),
        readProfileDetails(env.DB, account.id),
      ]);
      return { handleChange: summarizeHandleChange(claims, account.profile.handle, now), details };
    }),
    (env.AVATAR_UPLOADS === "open" || env.COVER_UPLOADS === "open") &&
      imageSwitch(env.DB).then(({ state }) => state === "open"),
    readCover(env.DB, locals.session.accountId, now),
    hasSelectedCover(env.DB, locals.session.accountId),
    readTactics(env.DB, locals.session.accountId),
  ]);
  const avatarUploads = uploadsOpen && env.AVATAR_UPLOADS === "open" ? "open" : "closed";
  const coverUploads = uploadsOpen && env.COVER_UPLOADS === "open" ? "open" : "closed";
  const { premiumUntil, ...records } = mypage;
  const premium = isPremium(premiumUntil ?? null, now);
  const offered = premiumOffered(env);
  const statsEntry = statsAccess(premium, offered) !== "hidden";
  const coverEntry = premiumEntry(premium, offered && coverUploads === "open") === "entry";
  const result: AccountPage = {
    mypage: records,
    now,
    cover,
    avatarUploads,
    coverUploads,
    premium,
    coverEntry,
    hasSelectedCover: selectedCover,
    statsEntry,
    usedTactics: tactics.map(({ id }) => id),
  };
  return { ...result, ...profileSettings };
}) satisfies PageServerLoad;
