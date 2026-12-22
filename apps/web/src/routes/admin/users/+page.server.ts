import { env } from "cloudflare:workers";
import { error } from "@sveltejs/kit";
import { isRoomId } from "#lib/server/room/room-id.ts";
import { findAdminRoom, searchAdminUsers } from "#lib/server/admin/users.ts";
import type { PageServerLoad } from "./$types";

export const load = (async ({ url, locals }) => {
  if (!locals.admin) error(404, "Not Found");
  const q = url.searchParams.get("q")?.trim() ?? "";
  if (!q) return { q, result: { kind: "empty" } as const };
  if (isRoomId(q)) {
    return {
      q,
      result: { kind: "room", room: await findAdminRoom(env.GAME_ROOM, q, env.DB) } as const,
    };
  }
  return {
    q,
    result: { kind: "users", ...(await searchAdminUsers(env.DB, q, Date.now())) } as const,
  };
}) satisfies PageServerLoad;
