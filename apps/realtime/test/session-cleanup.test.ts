import { createScheduledController } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, expect, test } from "vitest";
import worker from "../src/index.ts";
import { cleanupSessions } from "../src/session-cleanup.ts";

const now = 10_000;
const accountId = "cleanup-test";

afterEach(async () => {
  await env.DB.prepare("DELETE FROM accounts WHERE id = ?").bind(accountId).run();
});

async function seedSessions(...expiries: number[]) {
  const insert = env.DB.prepare(
    "INSERT INTO sessions (token_hash, account_id, created_at, expires_at) VALUES (?, ?, 0, ?)",
  );
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts (id, created_at) VALUES (?, 0)").bind(accountId),
    ...expiries.map((expiry) => insert.bind(String(expiry), accountId, expiry)),
  ]);
}

async function remainingExpiries() {
  const { results } = await env.DB.prepare(
    "SELECT expires_at FROM sessions WHERE account_id = ? ORDER BY expires_at",
  )
    .bind(accountId)
    .all<{ expires_at: number }>();
  return results.map(({ expires_at }) => expires_at);
}

test("期限が切れた行と予定時刻ぴったりに切れる行だけ消す", async () => {
  await seedSessions(now - 1, now, now + 1);
  expect(await cleanupSessions(env.DB, now)).toBe(2);
  expect(await remainingExpiries()).toEqual([now + 1]);
});

test("古い順に消し、指定の回数で止める", async () => {
  await seedSessions(now - 1, now - 5, now - 2, now - 4, now - 3);
  expect(await cleanupSessions(env.DB, now, { batchSize: 2, maxBatches: 2 })).toBe(4);
  expect(await remainingExpiries()).toEqual([now - 1]);
});

test("scheduled の予定時刻で期限切れを判定する", async () => {
  await seedSessions(now, now + 1);
  await worker.scheduled(
    createScheduledController({ scheduledTime: now, cron: "23 * * * *" }),
    env,
  );
  expect(await remainingExpiries()).toEqual([now + 1]);
});
