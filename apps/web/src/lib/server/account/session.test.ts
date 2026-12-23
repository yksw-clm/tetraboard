import { env } from "cloudflare:workers";
import { expect, test } from "vitest";
import type { UsageDataPoint } from "@tetraboard/usage-events";
import { readCookie } from "./cookie";
import { guestResponse } from "./guest";
import { createGuest, hashSessionToken, resolveSession, SESSION_LIFETIME_MS } from "./session";

const now = 1_800_000_000_000;
const day = 24 * 60 * 60 * 1000;
const token = "0123456789abcdef".repeat(4);
const db = env.DB;

function request(cookie?: string, url = "https://example.com/api/session"): Request {
  return new Request(url, cookie === undefined ? {} : { headers: { Cookie: cookie } });
}

function cookiePair(setCookie: string): string {
  return setCookie.slice(0, setCookie.indexOf(";"));
}

test("ゲストを作ったときだけ、ID なしで数える", async () => {
  const points: UsageDataPoint[] = [];
  const usage = { writeDataPoint: (point: UsageDataPoint) => void points.push(point) };
  const limiter = { limit: async () => ({ success: true }) };
  const response = await guestResponse(request(), null, { db, now, limiter, usage });
  const { account } = await response.json<{ account: { id: string } }>();
  await guestResponse(
    request(),
    { accountId: account.id, tokenHash: "test-session", suspension: null },
    { db, now, limiter, usage },
  );
  expect(points).toEqual([
    {
      indexes: ["guest_created"],
      blobs: ["guest_created", "", "", ""],
      doubles: [0, 0, 0, 0, 0, 0, 0, 0, 0],
    },
  ]);
});

test("ゲスト作成の応答の Cookie で同じアカウントを確認できる", async () => {
  const response = await guestResponse(request(), null, {
    db,
    now,
    limiter: { limit: async () => ({ success: true }) },
  });
  expect(response.status).toBe(201);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  const [setCookie] = response.headers.getSetCookie();
  expect(await resolveSession(db, request(cookiePair(setCookie!)), now)).toEqual({
    session: {
      accountId: (await response.json<{ account: { id: string } }>()).account.id,
      tokenHash: await hashSessionToken(readCookie(request(cookiePair(setCookie!)), "session")!),
      suspension: null,
    },
  });
});

test("Cookie がなければ D1 を読まず Cookie を変えない", async () => {
  const unusedDb: Pick<D1Database, "prepare"> = {
    prepare() {
      throw new Error("D1 を読んだ");
    },
  };
  expect(await resolveSession(unusedDb as D1Database, request(), now)).toEqual({ session: null });
});

test.each(["", "A".repeat(64), token])(
  "形の合わないか知らない資格 %s の Cookie を消す",
  async (value) => {
    expect(await resolveSession(db, request(`__Host-session=${value}`), now)).toEqual({
      session: null,
      setCookie: "__Host-session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0; Secure",
    });
  },
);

test("期限ちょうどに Cookie を消す", async () => {
  const guest = await createGuest(db, request(), now);
  expect(
    await resolveSession(db, request(cookiePair(guest.setCookie)), now + SESSION_LIFETIME_MS),
  ).toEqual({
    session: null,
    setCookie: "__Host-session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0; Secure",
  });
});

test("残り日数が 179 日を切ったときだけ期限を延ばす", async () => {
  const guest = await createGuest(db, request(), now);
  const withCookie = request(cookiePair(guest.setCookie));
  const expiry = db
    .prepare("SELECT expires_at FROM sessions WHERE account_id = ?")
    .bind(guest.accountId);
  const session = {
    accountId: guest.accountId,
    tokenHash: await hashSessionToken(readCookie(withCookie, "session")!),
    suspension: null,
  };

  for (const elapsed of [day - 1, day]) {
    expect(await resolveSession(db, withCookie, now + elapsed)).toEqual({ session });
    expect(await expiry.first("expires_at")).toBe(now + SESSION_LIFETIME_MS);
  }
  expect(await resolveSession(db, withCookie, now + day + 1)).toEqual({
    session,
    setCookie: guest.setCookie,
  });
  expect(await expiry.first("expires_at")).toBe(now + day + 1 + SESSION_LIFETIME_MS);
  expect(await resolveSession(db, withCookie, now + day + 2)).toEqual({ session });
});

test.each([
  ["https://example.com", "__Host-session", "; Secure"],
  ["http://localhost", "session", ""],
])("%s で Cookie の名前と属性をそろえる", async (url, name, secure) => {
  const guest = await createGuest(db, request(undefined, url), now);
  const pair = cookiePair(guest.setCookie);
  expect(pair).toMatch(new RegExp(`^${name}=[0-9a-f]{64}$`));
  expect(guest.setCookie).toBe(
    `${pair}; HttpOnly; SameSite=Lax; Path=/; Max-Age=15552000${secure}`,
  );
  expect(await resolveSession(db, request(pair, url), now)).toEqual({
    session: {
      accountId: guest.accountId,
      tokenHash: await hashSessionToken(pair.split("=")[1]!),
      suspension: null,
    },
  });
  expect(await resolveSession(db, request(`${name}=invalid`, url), now)).toEqual({
    session: null,
    setCookie: `${name}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secure}`,
  });
});

test.each(["a522d55c-f30e-44de-99ab-b329fbded075", "0123456789abcdefghijABCDEFGHIJKL"])(
  "旧版の ID %s に結び付いたセッションで本人と分かる",
  async (accountId) => {
    const legacyToken = accountId.includes("-") ? "1".repeat(64) : "2".repeat(64);
    await db.batch([
      db.prepare("INSERT INTO accounts (id, created_at) VALUES (?, ?)").bind(accountId, now),
      db
        .prepare(
          "INSERT INTO sessions (token_hash, account_id, created_at, expires_at, id, device) VALUES (?, ?, ?, ?, lower(hex(randomblob(16))), NULL)",
        )
        .bind(await hashSessionToken(legacyToken), accountId, now, now + SESSION_LIFETIME_MS),
    ]);
    expect(await resolveSession(db, request(`__Host-session=${legacyToken}`), now)).toEqual({
      session: { accountId, tokenHash: await hashSessionToken(legacyToken), suspension: null },
    });
  },
);

test("トークンの文字列から旧版と同じ SHA-256 を得る", async () => {
  expect(await hashSessionToken(token)).toBe(
    "a8ae6e6ee929abea3afcfc5258c8ccd6f85273e0d4626d26c7279f3250f77c8e",
  );
});

test("本人がいれば上限を数えず今のアカウントを返す", async () => {
  const guest = await createGuest(db, request(), now);
  const count = db.prepare("SELECT COUNT(*) AS count FROM accounts");
  const before = await count.first("count");
  const response = await guestResponse(
    request(),
    { accountId: guest.accountId, tokenHash: "test-session", suspension: null },
    {
      db,
      now,
      limiter: {
        async limit() {
          throw new Error("上限を数えた");
        },
      },
    },
  );
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ account: { id: guest.accountId } });
  expect(response.headers.getSetCookie()).toEqual([]);
  expect(await count.first("count")).toBe(before);
});

test("上限を超えると待ち時間を返しアカウントもセッションも増えない", async () => {
  const count = db.prepare(
    "SELECT (SELECT COUNT(*) FROM accounts) AS accounts, (SELECT COUNT(*) FROM sessions) AS sessions",
  );
  const before = await count.first();
  const incoming = new Request("https://example.com/api/session/guest", {
    method: "POST",
    headers: { "CF-Connecting-IP": "2001:db8::1" },
  });
  const response = await guestResponse(incoming, null, {
    db,
    now,
    limiter: {
      async limit({ key }) {
        expect(key).toBe("guest:2001:db8:0:0::/64");
        return { success: false };
      },
    },
  });
  expect(response.status).toBe(429);
  expect(response.headers.get("Retry-After")).toBe("60");
  expect(response.headers.getSetCookie()).toEqual([]);
  expect(await count.first()).toEqual(before);
});
