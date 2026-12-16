import { dev } from "$app/env";
import { error, text } from "@sveltejs/kit";
import { env } from "cloudflare:workers";

// 対局ルームの API ができたら、この開発用の経路を削除する（ADR 0005）。
export async function GET() {
  if (!dev) error(404);

  return text(await env.GAME_ROOM.getByName("ping").ping());
}
