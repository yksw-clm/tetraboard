import { error } from "@sveltejs/kit";
import { env } from "cloudflare:workers";
import { loadPlayers } from "#lib/server/profile/players.ts";
import { roomShape } from "#lib/server/room/http.ts";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ params, request }) => {
  const room = await roomShape(request, params.roomId, {
    rooms: env.GAME_ROOM,
    shapeLimiter: env.ROOM_SHAPE_RATE_LIMITER,
  });
  if (room === "not_found") error(404, { message: "ルームが見つかりません", roomNotFound: true });
  if (!room) return { shape: null, players: new Map() };
  const { seats, ...shape } = room;
  const players = await loadPlayers(
    env.DB,
    seats.flatMap((seat) => (seat?.kind === "human" ? [seat.playerId] : [])),
  );
  return { shape, players };
};
