import { env } from "cloudflare:workers";
import { error, redirect } from "@sveltejs/kit";
import { findPublicPlayer } from "#lib/server/profile/public-player.ts";
import { deletedPlayerMessage } from "#lib/profile/public-player-copy.ts";
import type { PageServerLoad } from "./$types";

export const trailingSlash = "ignore";

export const load: PageServerLoad = async ({ params, url, setHeaders }) => {
  setHeaders({ "X-Robots-Tag": "noindex" });
  const id = params.id.toLowerCase();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)) {
    error(404);
  }
  const row = await env.DB.prepare(
    "SELECT account_id FROM legacy_profile_ids WHERE public_profile_id = ?",
  )
    .bind(id)
    .first<{ account_id: string }>();
  if (!row) error(404);

  const player = await findPublicPlayer(env.DB, row.account_id);
  if (player.kind === "unknown") error(404);
  if (player.kind === "deleted") error(404, deletedPlayerMessage);
  redirect(player.handle ? 302 : 301, `/users/${player.segment}${url.search}`);
};
