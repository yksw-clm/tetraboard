import { clientAddress } from "@tetraboard/client-address";
import { decodeBase64url, decodePublicKey, isPushEndpoint } from "@tetraboard/web-push";
import { noPushGames, type PushGames } from "#lib/push/games.ts";
import { readBody } from "../read-body";

interface SubscriptionDeps {
  ownerId: string | undefined;
  publicKey: string | undefined;
  db: D1Database;
  limiter: { limit(options: { key: string }): Promise<{ success: boolean }> };
  now(): number;
}

const MAX_SUBSCRIPTIONS_PER_OWNER = 5;
const noStore = { "Cache-Control": "no-store" };

function invalid() {
  return Response.json({ error: { code: "invalid_request" } }, { status: 400, headers: noStore });
}

function gamesResponse(games: PushGames) {
  return Response.json({ games }, { headers: noStore });
}

export async function subscriptionResponse(
  request: Request,
  { ownerId, publicKey, db, limiter, now }: SubscriptionDeps,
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
    const selected = { "four-shogi": shogi, "four-reversi": reversi };
    if (!ownerId) {
      const updated = await db
        .prepare(`
          UPDATE push_subscriptions SET four_shogi = ?1, four_reversi = ?2
          WHERE endpoint = ?3 AND four_shogi >= ?1 AND four_reversi >= ?2
          RETURNING id
        `)
        .bind(Number(shogi), Number(reversi), endpoint)
        .first();
      return updated
        ? gamesResponse(selected)
        : new Response(null, { status: 401, headers: noStore });
    }
    const timestamp = now();
    const upsert = db
      .prepare(`
      INSERT INTO push_subscriptions (endpoint, p256dh, auth, four_shogi, four_reversi, created_at, seen_at, owner_id)
      VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6, ?7)
      ON CONFLICT(endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth,
        four_shogi = excluded.four_shogi, four_reversi = excluded.four_reversi,
        seen_at = excluded.seen_at, owner_id = excluded.owner_id, fail_count = 0, rejected_count = 0
    `)
      .bind(endpoint, p256dh, auth, Number(shogi), Number(reversi), timestamp, ownerId);
    const trim = db
      .prepare(`
      DELETE FROM push_subscriptions WHERE id IN (
        SELECT id FROM push_subscriptions WHERE owner_id = ?
        ORDER BY seen_at DESC, id DESC LIMIT -1 OFFSET ?
      )
    `)
      .bind(ownerId, MAX_SUBSCRIPTIONS_PER_OWNER);
    await db.batch([
      upsert,
      ...(replaces && replaces !== endpoint ? [remove(replaces)] : []),
      trim,
    ]);
    return gamesResponse(selected);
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
