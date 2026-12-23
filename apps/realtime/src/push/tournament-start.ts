import { clockLabel, parseTournamentSettings, TOURNAMENT_NOTICE_MS } from "@tetraboard/tournament";
import { createVapidSigner, sendPush, verifyVapidKeys } from "@tetraboard/web-push";

export const TOURNAMENT_PUSH_BUDGET_MS = 240_000;
export const MAX_SENDS_PER_RUN = 1000;
const PAGE = 100;
const CONCURRENCY = 6;
const jst = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const encoder = new TextEncoder();

interface Tournament {
  id: string;
  number: number;
  game_id: "four-shogi" | "four-reversi";
  starts_at: number;
  ends_at: number;
  settings: string;
  last_subscription_id: number | null;
}

interface Subscription {
  id: number;
  endpoint: string;
  p256dh: string;
  auth: string;
  seen_at: number;
}

function messageFor(tournament: Tournament, now: number) {
  const name = tournament.game_id === "four-shogi" ? "四人将棋" : "四人リバーシ";
  const settings = parseTournamentSettings(tournament.settings);
  const clock = settings ? `・持ち時間 ${clockLabel(settings.timeControl)}` : "";
  const tag = `tournament-${tournament.number}`;
  return {
    payload: encoder.encode(
      JSON.stringify({
        title: `${name}大会が ${jst.format(tournament.starts_at)} に始まります`,
        body: `第${tournament.number}回${clock}。${jst.format(tournament.ends_at)} まで、いつでも参加できます。`,
        url: `/tournaments/${tournament.number}`,
        tag,
      }),
    ),
    ttl: Math.max(60, Math.floor((tournament.ends_at - TOURNAMENT_NOTICE_MS - now) / 1000)),
    urgency: "high" as const,
    topic: tag,
  };
}

export async function sendTournamentStarts(
  db: D1Database,
  now: number,
  {
    vapid,
    fetcher,
    deadline,
  }: { vapid: Parameters<typeof createVapidSigner>[0]; fetcher: typeof fetch; deadline: number },
) {
  const counts = { tournaments: 0, sent: 0, gone: 0, failed: 0 };
  if (Date.now() >= deadline) return counts;
  await verifyVapidKeys(vapid, now);
  let attempted = 0;
  const writeBatches: D1PreparedStatement[][] = [];
  const { results: tournaments } = await db
    .prepare(`
    SELECT t.id, t.number, t.game_id, t.starts_at, t.ends_at, t.settings, p.last_subscription_id
    FROM tournaments t LEFT JOIN tournament_pushes p ON p.tournament_id = t.id
    WHERE t.starts_at > ?1 AND t.starts_at <= ?1 + ?2 AND t.cancelled_at IS NULL
      AND p.finished_at IS NULL AND t.game_id IN ('four-shogi', 'four-reversi')
    ORDER BY t.starts_at
  `)
    .bind(now, TOURNAMENT_NOTICE_MS)
    .all<Tournament>();
  const authorize = createVapidSigner(vapid, now);

  for (const tournament of tournaments) {
    if (Date.now() >= deadline || attempted >= MAX_SENDS_PER_RUN) break;
    const stopAt = Math.min(deadline, tournament.starts_at);
    if (Date.now() >= stopAt) continue;
    counts.tournaments++;
    const message = messageFor(tournament, now);
    const column = tournament.game_id === "four-shogi" ? "four_shogi" : "four_reversi";
    let last = tournament.last_subscription_id ?? 0;
    while (Date.now() < stopAt && attempted < MAX_SENDS_PER_RUN) {
      const { results: subscriptions } = await db
        .prepare(`
        SELECT id, endpoint, p256dh, auth, seen_at FROM push_subscriptions
        WHERE id > ? AND ${column} = 1 ORDER BY id LIMIT ?
      `)
        .bind(last, PAGE)
        .all<Subscription>();
      const writes: D1PreparedStatement[] = [];
      let processed = 0;
      while (
        processed < subscriptions.length &&
        Date.now() < stopAt &&
        attempted < MAX_SENDS_PER_RUN
      ) {
        const group = subscriptions.slice(
          processed,
          processed + Math.min(CONCURRENCY, MAX_SENDS_PER_RUN - attempted),
        );
        const timedFetch: typeof fetch = (input, init) => {
          const remaining = stopAt - Date.now();
          if (remaining <= 0) throw new Error("Tournament push deadline reached");
          return fetcher(input, { ...init, signal: AbortSignal.timeout(remaining) });
        };
        const results = await Promise.all(
          group.map(async (subscription) => {
            try {
              const { result, status } = await sendPush(
                timedFetch,
                subscription,
                message,
                vapid,
                now,
                authorize,
              );
              return result === "rejected" && status !== null && (status < 400 || status >= 500)
                ? "retry"
                : result;
            } catch {
              return "retry";
            }
          }),
        );
        attempted += group.length;
        for (const [index, subscription] of group.entries()) {
          const result = results[index];
          // 送っている間に端末から更新された購読を片付けない。
          const match = [
            subscription.id,
            subscription.endpoint,
            subscription.p256dh,
            subscription.auth,
            subscription.seen_at,
          ];
          const where = "id = ? AND endpoint = ? AND p256dh = ? AND auth = ? AND seen_at = ?";
          if (result === "sent") {
            counts.sent++;
            writes.push(
              db
                .prepare(`
                  UPDATE push_subscriptions SET fail_count = 0, rejected_count = 0
                  WHERE ${where} AND (fail_count > 0 OR rejected_count > 0)
                `)
                .bind(...match),
            );
          } else if (result === "gone") {
            counts.gone++;
            writes.push(db.prepare(`DELETE FROM push_subscriptions WHERE ${where}`).bind(...match));
          } else {
            counts.failed++;
            const [counter, otherCounter, limit] =
              result === "rejected"
                ? ["rejected_count", "fail_count", 3]
                : ["fail_count", "rejected_count", 10];
            writes.push(
              db
                .prepare(
                  `UPDATE push_subscriptions SET ${counter} = ${counter} + 1, ${otherCounter} = 0 WHERE ${where}`,
                )
                .bind(...match),
              db
                .prepare(`DELETE FROM push_subscriptions WHERE ${where} AND ${counter} >= ?`)
                .bind(...match, limit),
            );
          }
          last = subscription.id;
        }
        processed += group.length;
      }
      const finished = subscriptions.length < PAGE && processed === subscriptions.length;
      if (finished || processed > 0) {
        writes.push(
          db
            .prepare(`
          INSERT INTO tournament_pushes (tournament_id, last_subscription_id, finished_at)
          VALUES (?, ?, ?)
          ON CONFLICT(tournament_id) DO UPDATE SET
            last_subscription_id = MAX(last_subscription_id, excluded.last_subscription_id),
            finished_at = COALESCE(finished_at, excluded.finished_at)
        `)
            .bind(tournament.id, last, finished ? now : null),
        );
        writeBatches.push(writes);
      }
      if (finished || processed < subscriptions.length) break;
    }
  }
  if (attempted > 0 && counts.sent === 0 && counts.gone === 0) {
    throw new Error("Tournament push run had no successful results");
  }
  for (const writes of writeBatches) await db.batch(writes);
  return counts;
}
