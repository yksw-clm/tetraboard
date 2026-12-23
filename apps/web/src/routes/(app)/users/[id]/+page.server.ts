import { matchFilter } from "#lib/records/match-kind.ts";
import { env } from "cloudflare:workers";
import { error, redirect } from "@sveltejs/kit";
import { deletedPlayerMessage } from "#lib/profile/public-player-copy.ts";
import { readMypage } from "#lib/server/account/mypage.ts";
import { isPublicPlayerOwner, resolvePublicPlayer } from "#lib/server/profile/public-player.ts";
import { readCover } from "#lib/server/profile/cover.ts";
import type { PageServerLoad } from "./$types";

// 末尾のスラッシュも、ほかの URL の表記ゆれと同じ 301 でそろえる。
export const trailingSlash = "ignore";

export const load: PageServerLoad = async ({ params, url, locals, setHeaders, parent }) => {
  setHeaders({ "X-Robots-Tag": "noindex" });
  const player = await resolvePublicPlayer(env.DB, params.id, url.pathname);
  if (player.kind === "unknown") error(404);
  if (player.kind === "deleted") error(404, deletedPlayerMessage);
  if (player.kind === "redirect") redirect(player.status, player.path + url.search);
  const now = Date.now();
  const [mypage, own, cover, { account }] = await Promise.all([
    readMypage(env.DB, player.id, { filter: matchFilter(url.searchParams) }),
    isPublicPlayerOwner(env.DB, locals.session?.accountId, player.id),
    readCover(env.DB, player.id, now),
    parent(),
  ]);
  return {
    player,
    mypage,
    own,
    viewerMember: account.state === "member",
    canonicalUrl: `${url.origin}/users/${player.segment}`,
    cover,
    now,
  };
};
