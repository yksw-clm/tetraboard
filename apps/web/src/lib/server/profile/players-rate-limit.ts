import { env } from "cloudflare:workers";
import { clientAddress } from "@tetraboard/client-address";

// 本人がいなくても引けるので、接続元ごとに数える（ADR 0062 決定 7）。
export async function playersRateLimit(request: Request): Promise<Response | null> {
  const { success } = await env.PLAYERS_RATE_LIMITER.limit({
    key: `players:${clientAddress(request) ?? "unknown"}`,
  });
  if (success) return null;
  // cloudflare.config.ts の period に合わせる。
  return new Response(null, {
    status: 429,
    headers: { "Cache-Control": "no-store", "Retry-After": "60" },
  });
}
