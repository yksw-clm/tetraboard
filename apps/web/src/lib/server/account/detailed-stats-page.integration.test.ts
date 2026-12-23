import { env, withEnv } from "cloudflare:workers";
import { afterEach, expect, test, vi } from "vitest";
import { countD1Trips } from "../../../../test/d1-trips.ts";
import { load as loadMypage } from "../../../routes/(app)/account/+page.server";
import { load } from "../../../routes/(app)/account/stats/+page.server.ts";
import { readMypage } from "./mypage.ts";

const checkout = {
  STRIPE_SECRET_KEY: "sk_test_fake",
  STRIPE_WEBHOOK_SECRET: "whsec_fake",
  STRIPE_PRICE_MONTH: "price_month",
  STRIPE_PRICE_YEAR: "price_year",
};

afterEach(() => vi.restoreAllMocks());

const own = "stats-page-subscriber";
function loadStats(accountId?: string, query = "", open = false) {
  const result = withEnv({ ...env, ...checkout, PREMIUM_CHECKOUT: open ? "open" : "closed" }, () =>
    load({
      locals: { session: accountId ? { accountId, suspension: null } : null },
      url: new URL(`https://tetra.example/account/stats${query}`),
    } as unknown as Parameters<typeof load>[0]),
  );
  return { result };
}

test("受付が閉じていれば資格のない人に 404 を返す", async () => {
  const { result } = loadStats();
  await expect(result).rejects.toMatchObject({ status: 404 });
  await expect(loadStats("stats-page-guest").result).rejects.toMatchObject({ status: 404 });
});

test("受付中の非 Premium の人には、戦績を読まずに入口だけ返す", async () => {
  const trips = countD1Trips();
  await expect(loadStats(undefined, "", true).result).resolves.toEqual({ access: "entry" });
  expect(trips()).toBe(0);
  await expect(loadStats("stats-page-guest", "", true).result).resolves.toEqual({
    access: "entry",
  });
  expect(trips()).toBe(1);
});

test.each([false, true])("マイページのゲストの入口は受付状態で切り替わる（%s）", async (open) => {
  const result = await withEnv(
    { ...env, ...checkout, PREMIUM_CHECKOUT: open ? "open" : "closed" },
    () =>
      loadMypage({
        url: new URL("https://example.com/account"),
        locals: { session: { accountId: "stats-page-guest", suspension: null } },
        parent: async () => ({ account: { state: "guest" } }),
      } as Parameters<typeof loadMypage>[0]),
  );
  expect(result).toMatchObject({ statsEntry: open });
});

test("受付が閉じていても Premium の人は詳しい戦績を読める", async () => {
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts (id, created_at) VALUES (?, ?)").bind(own, now),
    env.DB.prepare(
      `
      INSERT INTO premium_subscriptions (subscription_id, account_id, status, plan, current_period_start,
        current_period_end, cancel_at_period_end, updated_at)
      VALUES ('stats-page-sub', ?, 'active', 'month', ?, ?, 1, ?)
    `,
    ).bind(own, now - 1000, now + 86_400_000, now),
    env.DB.prepare(
      `
      INSERT INTO matches (id, public_id, game_id, rules_version, settings, seat_count, started_at, ended_at, outcome_detail)
      VALUES ('stats-page-match', 'public-stats-page-match', 'shogi', 1, '{}', 2, ?, ?, '{"reason":"checkmate"}')
    `,
    ).bind(now - 1, now),
    env.DB.prepare(
      `
      INSERT INTO match_players (match_id, seat, kind, account_id, rank, ended_at, turn_order)
      VALUES ('stats-page-match', 0, 'human', ?, 1, ?, 2), ('stats-page-match', 1, 'human', 'stats-page-rival', 2, ?, 1)
    `,
    ).bind(own, now, now),
  ]);
  const { result } = loadStats(own, "?game=shogi&period=3m");
  await expect(result).resolves.toMatchObject({
    access: "stats",
    stats: { gameId: "shogi", period: "3m", total: 1, bestStreak: 1 },
    games: expect.arrayContaining([expect.objectContaining({ id: "shogi" })]),
  });
  await expect(loadStats(own).result).resolves.toMatchObject({
    access: "stats",
    stats: { gameId: "four-shogi", total: 0 },
  });

  const trips = countD1Trips();
  const publicRecords = await readMypage(env.DB, own);
  const publicTrips = trips();
  const privateRecords = await readMypage(env.DB, own, { premium: true });
  expect(trips() - publicTrips).toBe(publicTrips);
  expect(publicRecords).not.toHaveProperty("premiumUntil");
  expect(privateRecords.premiumUntil).toBe(now + 86_400_000);
});
