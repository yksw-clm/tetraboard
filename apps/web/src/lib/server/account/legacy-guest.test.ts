import { env } from "cloudflare:workers";
import { expect, onTestFinished, test } from "vitest";
import { readCookie } from "./cookie";
import {
  adoptLegacyGuest,
  LEGACY_GUEST_COOKIE,
  legacyGuestCookieDeletion,
  parseRollbackWindowEnd,
} from "./legacy-guest";
import { hashSessionToken, resolveSession } from "./session";

const now = 1_800_000_000_000;
const maxAge = 15_552_000_000;
const token = "0123456789abcdef".repeat(4);
const accountId = "legacy-guest";
const db = env.DB;

function request(value = token) {
  return new Request("https://example.com/api/session", {
    headers: {
      Cookie: `other=1; ${LEGACY_GUEST_COOKIE}=${value}`,
      "User-Agent": "iPhone Safari/605.1.15",
    },
  });
}

async function seedLegacySession(expiresAt: number) {
  const createdAt = expiresAt - maxAge;
  const hash = await hashSessionToken(token);
  await db.batch([
    db.prepare("INSERT INTO accounts (id, created_at) VALUES (?, ?)").bind(accountId, createdAt),
    db
      .prepare(
        "INSERT INTO sessions (token_hash, account_id, created_at, expires_at, max_age_ms, id, device) VALUES (?, ?, ?, ?, ?, lower(hex(randomblob(16))), NULL)",
      )
      .bind(hash, accountId, createdAt, expiresAt, maxAge),
  ]);
  onTestFinished(async () => {
    await db.prepare("DELETE FROM accounts WHERE id = ?").bind(accountId).run();
  });
  return db.prepare("SELECT * FROM sessions WHERE token_hash = ?").bind(hash);
}

test("移したゲストを同じアカウントの新しいセッションに付け替え、古い行を残す", async () => {
  const old = await seedLegacySession(now + maxAge / 2);
  const before = await old.first();
  const original = request();
  const adopted = await adoptLegacyGuest(db, original, now);
  expect(adopted).not.toBeNull();
  const newToken = readCookie(adopted!.request, "session")!;
  expect(newToken).not.toBe(token);
  expect(adopted!.request.headers.get("Cookie")).toBe(
    `${original.headers.get("Cookie")}; __Host-session=${newToken}`,
  );
  expect(adopted!.setCookie).toBe(
    `__Host-session=${newToken}; HttpOnly; SameSite=Lax; Path=/; Max-Age=15552000; Secure`,
  );
  const newHash = await hashSessionToken(newToken);
  expect(
    await db.prepare("SELECT * FROM sessions WHERE token_hash = ?").bind(newHash).first(),
  ).toEqual({
    token_hash: newHash,
    account_id: accountId,
    created_at: now,
    expires_at: now + maxAge,
    max_age_ms: maxAge,
    id: expect.stringMatching(/^[0-9a-f]{32}$/),
    device: "iphone/safari",
  });
  expect(await resolveSession(db, adopted!.request, now)).toEqual({
    session: { accountId, tokenHash: newHash, suspension: null },
  });
  expect(await old.first()).toEqual(before);
});

test("同時に来た要求もあとから来た要求も同じゲストを使う", async () => {
  const old = await seedLegacySession(now + maxAge);
  const accounts = db.prepare("SELECT COUNT(*) AS count FROM accounts");
  const before = await accounts.first("count");
  const simultaneous = await Promise.all([
    adoptLegacyGuest(db, request(), now),
    adoptLegacyGuest(db, request(), now),
  ]);
  const later = now + maxAge / 2;
  const third = await adoptLegacyGuest(db, request(), later);
  const hashes = new Set<string>();
  for (const adopted of [...simultaneous, third]) {
    expect(adopted).not.toBeNull();
    const { session } = await resolveSession(db, adopted!.request, later);
    expect(session?.accountId).toBe(accountId);
    hashes.add(session!.tokenHash);
  }
  expect(hashes.size).toBe(3);
  expect(await accounts.first("count")).toBe(before);
  expect(await old.first("expires_at")).toBe(now + maxAge);
});

test("期限切れか見つからない行は付け替えない", async () => {
  const old = await seedLegacySession(now);
  const sessions = db.prepare("SELECT COUNT(*) AS count FROM sessions");
  const before = await sessions.first("count");
  expect(await adoptLegacyGuest(db, request(), now)).toBeNull();
  expect(await sessions.first("count")).toBe(before);
  expect(await old.first("expires_at")).toBe(now);
  expect(await adoptLegacyGuest(db, request("f".repeat(64)), now)).toBeNull();
  expect(await sessions.first("count")).toBe(before);
});

test.each([token.toUpperCase(), token.slice(1)])(
  "形の合わない Cookie は D1 を読まない",
  async (value) => {
    const unusedDb: Pick<D1Database, "prepare"> = {
      prepare() {
        throw new Error("D1 を読んだ");
      },
    };
    expect(await adoptLegacyGuest(unusedDb as D1Database, request(value), now)).toBeNull();
  },
);

test("退会したゲストは付け替えない", async () => {
  const old = await seedLegacySession(now + maxAge);
  await db.prepare("DELETE FROM accounts WHERE id = ?").bind(accountId).run();
  expect(await old.first()).toBeNull();
  expect(await adoptLegacyGuest(db, request(), now)).toBeNull();
});

test("停止中のゲストも付け替え、セッションに停止を返す", async () => {
  await seedLegacySession(now + maxAge);
  await db
    .prepare("INSERT INTO account_suspensions VALUES (?, 'spam', ?, NULL, 'admin')")
    .bind(accountId, now)
    .run();
  const adopted = await adoptLegacyGuest(db, request(), now);
  expect(adopted).not.toBeNull();
  const { session } = await resolveSession(db, adopted!.request, now);
  expect(session).toMatchObject({ accountId, suspension: { reason: "spam", endsAt: null } });
});

test("時差を明記した時刻を読む", () => {
  const end = Date.UTC(2027, 2, 27, 20, 30);
  expect(parseRollbackWindowEnd("2027-03-28T05:30:00+09:00")).toBe(end);
  expect(parseRollbackWindowEnd("2027-03-27T20:30:00Z")).toBe(end);
  expect(parseRollbackWindowEnd("2027-03-27T20:30Z")).toBe(end);
});

test.each(["2027-03-28T05:30:00", "", undefined, "invalid", "2027-13-28T05:30Z", 0])(
  "読めない期間の終わり %s は設定なしとして扱う",
  (value) => {
    expect(parseRollbackWindowEnd(value)).toBeNull();
  },
);

test("旧版の Cookie の削除には HTTPS のときだけ Secure を付ける", () => {
  const deletion = "tetraboard-2026.guest=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0";
  expect(legacyGuestCookieDeletion(new Request("https://example.com"))).toBe(`${deletion}; Secure`);
  expect(legacyGuestCookieDeletion(new Request("http://example.com"))).toBe(deletion);
});
