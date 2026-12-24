import { env } from "cloudflare:workers";
import { error } from "@sveltejs/kit";
import { readTournament } from "#lib/server/tournaments/reads.ts";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ params, locals, setHeaders, depends }) => {
  depends("tournament:detail");
  setHeaders({ "X-Robots-Tag": "noindex" });
  const now = Date.now();
  const [tournament, topic] = await Promise.all([
    readTournament(env.DB, params.id, locals.session?.accountId ?? null, now),
    // 大会の話題（ADR 0175 の決定 5）。旧版の回にはない。
    /^[1-9]\d*$/.test(params.id)
      ? env.DB.prepare(`SELECT b.id FROM board_topics b
          JOIN tournaments t ON t.id = b.tournament_id WHERE t.number = ?`)
          .bind(params.id)
          .first<{ id: number }>()
      : null,
  ]);
  if (!tournament) error(404);
  return {
    ...tournament,
    now,
    boardTopic: topic?.id ?? null,
    push: Boolean(env.VAPID_PUBLIC_KEY),
    vapidPublicKey: env.VAPID_PUBLIC_KEY ?? null,
    suspended: !!locals.session?.suspension,
  };
};
