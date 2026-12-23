import { clientAddress } from "@tetraboard/client-address";
import { decodeBase64url, decodePublicKey, isPushEndpoint } from "@tetraboard/web-push";
import { noPushGames, type PushGames } from "#lib/push/games.ts";
import { readBody } from "../read-body";

interface SubscriptionDeps {
  publicKey: string | undefined;
  db: D1Database;
  limiter: { limit(options: { key: string }): Promise<{ success: boolean }> };
  now(): number;
}

const noStore = { "Cache-Control": "no-store" };

function invalid() {
  return Response.json({ error: { code: "invalid_request" } }, { status: 400, headers: noStore });
}

function gamesResponse(games: PushGames) {
  return Response.json({ games }, { headers: noStore });
}

export async function subscriptionResponse(
  request: Request,
  { publicKey, db, limiter, now }: SubscriptionDeps,
): Promise<Response> {
  if (!publicKey) return new Response(null, { status: 404, headers: noStore });
  const { success } = await limiter.limit({ key: `push:${clientAddress(request) ?? "unknown"}` });
  if (!success) {
    return Response.json(
      { error: { code: "push_limit" } },
      {
        status: 429,
        headers: { ...noStore, "Retry-After": "60" },
      },
    );
  }

  const input = await readBody(request, false, 4096);
  const endpoint = input?.endpoint;
  if (typeof endpoint !== "string" || !isPushEndpoint(endpoint)) return invalid();
  const remove = (value: string) =>
    db.prepare("DELETE FROM push_subscriptions WHERE endpoint = ?").bind(value);

  if (request.method === "DELETE") {
    await remove(endpoint).run();
    return new Response(null, { status: 204, headers: noStore });
  }

  const keys = input?.keys;
  const replaces = input?.replaces;
  const games = input?.games;
  if (!keys || typeof keys !== "object" || !("p256dh" in keys) || !("auth" in keys))
    return invalid();
  const { p256dh, auth } = keys;
  if (typeof p256dh !== "string" || typeof auth !== "string") return invalid();
  try {
    decodePublicKey(p256dh);
    decodeBase64url(auth, 16);
  } catch {
    return invalid();
  }
  if (replaces !== undefined && (typeof replaces !== "string" || !isPushEndpoint(replaces)))
    return invalid();

  if (games !== undefined) {
    if (
      !games ||
      typeof games !== "object" ||
      !("four-shogi" in games) ||
      !("four-reversi" in games)
    )
      return invalid();
    const { "four-shogi": shogi, "four-reversi": reversi } = games;
    if (typeof shogi !== "boolean" || typeof reversi !== "boolean") return invalid();
    if (!shogi && !reversi) {
      await remove(endpoint).run();
      return gamesResponse(noPushGames);
    }
    const timestamp = now();
    const upsert = db
      .prepare(`
      INSERT INTO push_subscriptions (endpoint, p256dh, auth, four_shogi, four_reversi, created_at, seen_at)
      VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)
      ON CONFLICT(endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth,
        four_shogi = excluded.four_shogi, four_reversi = excluded.four_reversi,
        seen_at = excluded.seen_at, fail_count = 0
    `)
      .bind(endpoint, p256dh, auth, Number(shogi), Number(reversi), timestamp);
    if (replaces && replaces !== endpoint) await db.batch([upsert, remove(replaces)]);
    else await upsert.run();
    return gamesResponse({ "four-shogi": shogi, "four-reversi": reversi });
  }

  const updated = await db
    .prepare(`
    UPDATE push_subscriptions
    SET endpoint = ?1, p256dh = ?2, auth = ?3, seen_at = ?4
    WHERE endpoint = ?1 OR (
      endpoint = ?5 AND NOT EXISTS (SELECT 1 FROM push_subscriptions WHERE endpoint = ?1)
    )
    RETURNING four_shogi, four_reversi
  `)
    .bind(endpoint, p256dh, auth, now(), replaces ?? null)
    .first<{ four_shogi: number; four_reversi: number }>();
  return gamesResponse(
    updated
      ? { "four-shogi": Boolean(updated.four_shogi), "four-reversi": Boolean(updated.four_reversi) }
      : noPushGames,
  );
}
