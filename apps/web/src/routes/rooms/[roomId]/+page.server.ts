import { error } from "@sveltejs/kit";
import { env } from "cloudflare:workers";
import { loadPlayersWithCovers } from "#lib/server/profile/cover.ts";
import { latestRoomMatchPublicId } from "#lib/server/room/latest-match.ts";
import { isRoomId } from "#lib/server/room/room-id.ts";
import { roomShape } from "#lib/server/room/http.ts";
import { readAppearance } from "#lib/server/appearance/read.ts";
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
  if (!room) return { suspension, shape: null, players: new Map(), ...(await ownAppearance) };
  const { seats, ...shape } = room;
  const [players, appearance] = await Promise.all([
    loadPlayersWithCovers(
      env.DB,
      seats.flatMap((seat) => (seat?.kind === "human" ? [seat.playerId] : [])),
    ),
    ownAppearance,
  ]);
  return { suspension, shape, players, ...appearance };
};
