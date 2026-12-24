import { error } from "@sveltejs/kit";
import { env } from "cloudflare:workers";
import { loadPlayersWithCovers } from "#lib/server/profile/cover.ts";
import { latestRoomMatchPublicId } from "#lib/server/room/latest-match.ts";
import { isRoomId } from "#lib/server/room/room-id.ts";
import { roomShape } from "#lib/server/room/http.ts";
import { readAppearance } from "#lib/server/appearance/read.ts";
import { roomChampions } from "#lib/server/tournaments/champions.ts";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ params, request, locals, setHeaders }) => {
  setHeaders({ "Cache-Control": "no-store" });
  const suspension = locals.session?.suspension ?? null;
  const room = await roomShape(request, params.roomId, {
    rooms: env.GAME_ROOM,
    shapeLimiter: env.ROOM_SHAPE_RATE_LIMITER,
  });
  if (room === "not_found") {
    const matchPublicId = isRoomId(params.roomId)
      ? await latestRoomMatchPublicId(env.DB, params.roomId).catch(() => null)
      : null;
    error(404, {
      message: "ルームが見つかりません",
      roomNotFound: true,
      ...(matchPublicId ? { matchPublicId } : {}),
    });
  }
  const ownAppearance = readAppearance(env.DB, locals.session?.accountId ?? null);
  // 結果のシートの「ログインして記録を残す」に使う。セッションがなければ、席に着くときにゲストになる。
  const member = isMember(env.DB, locals.session?.accountId ?? null);
  if (!room) {
    const [appearance, guest] = await Promise.all([ownAppearance, member.then((m) => !m)]);
    return { suspension, shape: null, players: new Map(), guest, ...appearance };
  }
  const { seats, ...shape } = room;
  const [players, appearance, memberViewer, champions] = await Promise.all([
    loadPlayersWithCovers(
      env.DB,
      seats.flatMap((seat) => (seat?.kind === "human" ? [seat.playerId] : [])),
    ),
    ownAppearance,
    member,
    // 印は飾りなので、読めなくてもルームは開く。
    roomChampions(env.DB, shape.gameId, env.WEEKLY_TOURNAMENTS === "open").catch(() => []),
  ]);
  return {
    suspension,
    shape,
    players,
    guest: !memberViewer,
    ...(champions.length ? { champions } : {}),
    ...appearance,
  };
};

/** ログインの手段を持つアカウントか（ADR 0029）。セッションがなければ偽。 */
async function isMember(db: D1Database, accountId: string | null): Promise<boolean> {
  if (accountId === null) return false;
  const found = await db
    .prepare("SELECT 1 AS found FROM account_identities WHERE account_id = ? LIMIT 1")
    .bind(accountId)
    .first<number>("found");
  return found !== null;
}
