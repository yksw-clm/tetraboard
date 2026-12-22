import { env } from "cloudflare:workers";
import { error } from "@sveltejs/kit";
import { isRoomId } from "#lib/server/room/room-id.ts";
import { findAdminRoom, searchAdminUsers } from "#lib/server/admin/users.ts";
import type { PageServerLoad } from "./$types";

export const load = (async ({ url, locals }) => {
  if (!locals.admin) error(404, "Not Found");
  const q = url.searchParams.get("q")?.trim() ?? "";
  if (!q) return { q, result: { kind: "empty" } as const };
  // ルーム ID の形（10 字の英数字）は @ID や名前とも重なりうるので、ルームを引いたうえでユーザーも探す。
  const [room, users] = await Promise.all([
    isRoomId(q) ? findAdminRoom(env.GAME_ROOM, q, env.DB) : null,
    searchAdminUsers(env.DB, q, Date.now()),
  ]);
  return { q, result: { kind: "users", roomQuery: isRoomId(q), room, ...users } as const };
}) satisfies PageServerLoad;
