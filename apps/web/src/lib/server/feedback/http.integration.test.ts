import { env } from "cloudflare:workers";
import { beforeEach, expect, test, vi } from "vitest";
import { commentResponse, feedbackResponse } from "./http";
import { FEEDBACK_RETENTION_MS } from "./retention";

beforeEach(async () => {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM feedback"),
    env.DB.prepare("INSERT OR IGNORE INTO accounts VALUES (?, 0)").bind(session.accountId),
  ]);
});

const now = FEEDBACK_RETENTION_MS + 3_600_000;
const session = { accountId: "feedback-sender", tokenHash: "test-session", suspension: null };
const valid = { kind: "bug", body: "  最初\r\n次  " };

function post(body: unknown, userAgent?: string) {
  return new Request("https://example.com/api/feedback", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "CF-Connecting-IP": "192.0.2.1",
      ...(userAgent === undefined ? {} : { "User-Agent": userAgent }),
    },
    body: JSON.stringify(body),
  });
}

function deps() {
  return {
    db: env.DB,
    limiter: {
      limit: vi.fn<(options: { key: string }) => Promise<{ success: boolean }>>(async () => ({
        success: true,
      })),
    },
    now: () => now,
    newId: () => crypto.randomUUID(),
  };
}

test("正規化して保存し、不正な付帯情報は受け付けを妨げない", async () => {
  const options = deps();
  const sent = await feedbackResponse(
    post(
      { ...valid, page: "/rooms/0000000001", viewport: { width: 390, height: 664 } },
      "u".repeat(301),
    ),
    session,
    options,
  );
  expect(sent.status).toBe(201);
  expect(sent.headers.get("Cache-Control")).toBe("no-store");
  expect(await sent.json()).toEqual({ status: "accepted" });
  expect(await env.DB.prepare("SELECT * FROM feedback").first()).toMatchObject({
    account_id: session.accountId,
    kind: "bug",
    body: "最初\n次",
    page: "/rooms/0000000001",
    user_agent: "u".repeat(300),
    viewport: "390x664",
    status: "new",
    checked_by: null,
    checked_at: null,
    created_at: now,
  });

  for (const [page, viewport] of [
    ["//example.com", { width: 1, height: 10001 }],
    ["/settings?secret=1", { width: 0, height: 1 }],
    ["/settings#section", { width: 1.5, height: 2 }],
    ["/" + "a".repeat(200), { width: "390", height: 664 }],
  ]) {
    expect(
      (
        await feedbackResponse(
          post({
            kind: "other",
            body: "👩‍💻",
            page,
            viewport,
            userAgent: "偽の値",
          }),
          session,
          options,
        )
      ).status,
    ).toBe(201);
  }
  const { results } = await env.DB.prepare(
    "SELECT page, viewport, user_agent FROM feedback WHERE kind = 'other'",
  ).all();
  expect(results).toEqual(
    Array.from({ length: 4 }, () => ({
      page: null,
      viewport: null,
      user_agent: null,
    })),
  );
});

test("不正な体とセッションなしを接続元の上限より先に断る", async () => {
  const options = deps();
  for (const body of [
    [],
    { ...valid, body: "" },
    { ...valid, body: " \r\n　" },
    { ...valid, body: "e\u0301".repeat(1001) },
    { ...valid, body: "内容\t" },
    { ...valid, kind: "unknown" },
  ]) {
    const response = await feedbackResponse(post(body), null, options);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: { code: "invalid_request" } });
  }
  const response = await feedbackResponse(post(valid), null, options);
  expect(response.status).toBe(401);
  expect(await response.json()).toEqual({ error: { code: "unauthenticated" } });
  expect(options.limiter.limit).not.toHaveBeenCalled();
});

test("接続元で 429 を返し、Retry-After は 60 秒", async () => {
  const options = deps();
  options.limiter.limit.mockResolvedValue({ success: false });
  const response = await feedbackResponse(post(valid), session, options);
  expect(response.status).toBe(429);
  expect(response.headers.get("Retry-After")).toBe("60");
  expect(await response.json()).toEqual({ error: { code: "feedback_limit" } });
  expect(options.limiter.limit).toHaveBeenCalledExactlyOnceWith({ key: "feedback:192.0.2.1" });
});

test("取得済みのセッションでも送り主が消えていたら保存しない", async () => {
  await env.DB.prepare("DELETE FROM accounts WHERE id = ?").bind(session.accountId).run();
  const response = await feedbackResponse(post(valid), session, deps());
  expect(response.status).toBe(401);
  expect(await env.DB.prepare("SELECT * FROM feedback").first()).toBeNull();
});

test("同時送信でも 1 時間に 10 件まで受け付け、期限切れは 100 行ずつ消す", async () => {
  await env.DB.prepare(`WITH RECURSIVE ids(n) AS (VALUES(1) UNION ALL SELECT n + 1 FROM ids WHERE n < 101)
    INSERT INTO feedback (id, account_id, kind, body, status, created_at)
    SELECT 'old-' || n, ?, 'bug', '期限切れ', 'checked', ? FROM ids`)
    .bind(session.accountId, now - FEEDBACK_RETENTION_MS - 1)
    .run();
  const options = deps();
  const send = () => feedbackResponse(post(valid), session, options);
  expect((await send()).status).toBe(201);
  expect(
    await env.DB.prepare("SELECT count(*) AS count FROM feedback WHERE status = 'checked'").first(
      "count",
    ),
  ).toBe(1);

  const responses = await Promise.all(Array.from({ length: 10 }, send));
  expect(responses.filter(({ status }) => status === 201)).toHaveLength(9);
  const limited = responses.filter(({ status }) => status === 429);
  expect(limited).toHaveLength(1);
  expect(limited.map((response) => response.headers.get("Retry-After"))).toEqual(["3600"]);
  expect(await limited[0]!.json()).toEqual({ error: { code: "feedback_limit" } });
  expect(await env.DB.prepare("SELECT count(*) AS count FROM feedback").first("count")).toBe(10);
});

test("利用停止についてのフィードバックは止めている間だけ受け付ける", async () => {
  const body = { ...valid, kind: "suspension" };
  const denied = await feedbackResponse(post(body), session, deps());
  expect(denied.status).toBe(400);
  expect(await denied.json()).toEqual({ error: { code: "invalid_request" } });
  const accepted = await feedbackResponse(
    post(body),
    {
      ...session,
      suspension: { reason: "spam", endsAt: null },
    },
    deps(),
  );
  expect(accepted.status).toBe(201);
  expect(await env.DB.prepare("SELECT kind FROM feedback").first("kind")).toBe("suspension");
});

const rating = { kind: "rating", rating: 4, gameId: "shogi", matchKind: "practice", withCpu: true };

test("星の数、ゲーム、対局の種類と CPU の有無を確かめる", async () => {
  for (const invalid of [
    { rating: 0 },
    { rating: 6 },
    { rating: 2.5 },
    { rating: "4" },
    { gameId: "unknown" },
    { matchKind: "other" },
    { withCpu: 1 },
  ]) {
    const response = await feedbackResponse(post({ ...rating, ...invalid }), session, deps());
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: { code: "invalid_request" } });
  }
  expect((await feedbackResponse(post(rating), null, deps())).status).toBe(401);
});

function patch(body: string) {
  return new Request("https://example.com/api/feedback/selected", {
    method: "PATCH",
    headers: { "Content-Type": "application/json", "CF-Connecting-IP": "192.0.2.1" },
    body: JSON.stringify({ body }),
  });
}

test("星を保存して、本人だけが 10 分以内に 1 回だけひとことを足せる", async () => {
  const options = deps();
  const response = await feedbackResponse(post(rating), session, options);
  expect(response.status).toBe(201);
  const { id, status } = await response.json<{ id: string; status: string }>();
  expect(status).toBe("accepted");
  expect(await env.DB.prepare("SELECT * FROM feedback").first()).toMatchObject({
    id,
    kind: "rating",
    rating: 4,
    game_id: "shogi",
    match_kind: "practice",
    with_cpu: 1,
    body: "",
  });
  const send = (accountId: string, elapsed: number) =>
    commentResponse(patch(" ひとこと\r\nです "), { ...session, accountId }, id, {
      ...options,
      now: () => now + elapsed,
    });
  const other = await send("other", 0);
  expect(other.status).toBe(404);
  expect(await other.json()).toEqual({ error: { code: "not_found" } });
  expect((await send(session.accountId, 600001)).status).toBe(404);
  const replies = await Promise.all([
    send(session.accountId, 600000),
    send(session.accountId, 600000),
  ]);
  expect(replies.map((r) => r.status).toSorted((a, b) => a - b)).toEqual([200, 404]);
  expect(await env.DB.prepare("SELECT body FROM feedback").first("body")).toBe("ひとこと\nです");
});

test("ひとことは本文とセッションと接続元の上限を確かめ、星以外には足さない", async () => {
  const options = deps();
  await env.DB.prepare(
    "INSERT INTO feedback (id,account_id,kind,body,created_at) VALUES ('selected',?,'bug','',?)",
  )
    .bind(session.accountId, now)
    .run();
  for (const body of [" ", "あ".repeat(1001), "あ\t"]) {
    expect((await commentResponse(patch(body), session, "selected", options)).status).toBe(400);
  }
  expect((await commentResponse(patch("文"), null, "selected", options)).status).toBe(401);
  expect((await commentResponse(patch("文"), session, "selected", options)).status).toBe(404);
  expect(options.limiter.limit).toHaveBeenCalledExactlyOnceWith({ key: "feedback:192.0.2.1" });
  options.limiter.limit.mockResolvedValue({ success: false });
  expect((await commentResponse(patch("文"), session, "selected", options)).status).toBe(429);
});
