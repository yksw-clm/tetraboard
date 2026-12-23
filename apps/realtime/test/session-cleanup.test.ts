import { createScheduledController } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, expect, test } from "vitest";
import worker from "../src/index.ts";
import { cleanupSessions, GUEST_SESSION_GRACE_MS } from "../src/session-cleanup.ts";

const now = GUEST_SESSION_GRACE_MS + 10_000;
const accountId = "cleanup-test";

afterEach(async () => {
  await env.DB.prepare("DELETE FROM accounts WHERE id = ?").bind(accountId).run();
});

async function seedSessions(kind: "member" | "guest", ...expiries: number[]) {
  const insert = env.DB.prepare(
    "INSERT INTO sessions (token_hash, account_id, created_at, expires_at, id, device) VALUES (?, ?, 0, ?, lower(hex(randomblob(16))), NULL)",
  );
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts (id, created_at) VALUES (?, 0)").bind(accountId),
    ...(kind === "member"
      ? [
          env.DB.prepare(
            "INSERT INTO account_identities VALUES ('google', 'cleanup-subject', ?, 0)",
          ).bind(accountId),
        ]
      : []),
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
  await seedSessions("member", now - 1, now, now + 1);
  expect(await cleanupSessions(env.DB, now)).toBe(2);
  expect(await remainingExpiries()).toEqual([now + 1]);
});

test("古い順に消し、指定の回数で止める", async () => {
  await seedSessions("member", now - 1, now - 5, now - 2, now - 4, now - 3);
  expect(await cleanupSessions(env.DB, now, { batchSize: 2, maxBatches: 2 })).toBe(4);
  expect(await remainingExpiries()).toEqual([now - 1]);
});

test("scheduled の予定時刻で期限切れを判定する", async () => {
  await seedSessions("member", now, now + 1);
  await worker.scheduled(
    createScheduledController({ scheduledTime: now, cron: "23 * * * *" }),
    env,
  );
  expect(await remainingExpiries()).toEqual([now + 1]);
});

test("ゲストの期限切れの行は、期限から 30 日たってから消す", async () => {
  const grace = GUEST_SESSION_GRACE_MS;
  await seedSessions("guest", now - grace - 1, now - grace, now - grace + 1, now, now + 1);
  expect(await cleanupSessions(env.DB, now)).toBe(2);
  expect(await remainingExpiries()).toEqual([now - grace + 1, now, now + 1]);
});

test("昇格して手段を持ったアカウントの期限切れの行は、すぐ消す", async () => {
  await seedSessions("guest", now - 1, now + 1);
  expect(await cleanupSessions(env.DB, now)).toBe(0);
  await env.DB.prepare("INSERT INTO account_identities VALUES ('google', 'promoted', ?, 0)")
    .bind(accountId)
    .run();
  expect(await cleanupSessions(env.DB, now)).toBe(1);
  expect(await remainingExpiries()).toEqual([now + 1]);
});

test("残したゲストの行を飛ばしても、そのあとの会員の行を上限まで消す", async () => {
  await seedSessions("guest", now - 3, now - 2);
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts (id, created_at) VALUES ('cleanup-member', 0)"),
    env.DB.prepare(
      "INSERT INTO account_identities VALUES ('google', 'cleanup-member', 'cleanup-member', 0)",
    ),
    env.DB.prepare(
      "INSERT INTO sessions (token_hash, account_id, created_at, expires_at, id, device) VALUES ('m1', 'cleanup-member', 0, ?, lower(hex(randomblob(16))), NULL), ('m2', 'cleanup-member', 0, ?, lower(hex(randomblob(16))), NULL)",
    ).bind(now - 1, now),
  ]);
  try {
    expect(await cleanupSessions(env.DB, now, { batchSize: 1, maxBatches: 5 })).toBe(2);
    expect(await remainingExpiries()).toEqual([now - 3, now - 2]);
  } finally {
    await env.DB.prepare("DELETE FROM accounts WHERE id = 'cleanup-member'").run();
  }
});
