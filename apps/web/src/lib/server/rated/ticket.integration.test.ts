import { env } from "cloudflare:workers";
import { isRatedOpen } from "@tetraboard/rating/public";
import type { MatchQueueRpc } from "@tetraboard/realtime-api";
import { expect, test, vi } from "vitest";
import type { Session } from "../account/session";
import { ratedTicketResponse } from "./ticket";

vi.mock("@tetraboard/rating/public", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tetraboard/rating/public")>();
  return { ...actual, isRatedOpen: vi.fn<typeof isRatedOpen>(actual.isRatedOpen) };
});

function setup(status: "playing" | "finished" | "none" = "none") {
  const accountId = crypto.randomUUID();
  const limit = vi.fn<RateLimit["limit"]>(async () => ({ success: true }));
  const issueTicket = vi
    .fn<MatchQueueRpc["issueTicket"]>()
    .mockResolvedValue({ ok: true, value: { ticket: "abc" } });
  const getByName = vi.fn<(name: string) => Pick<MatchQueueRpc, "issueTicket">>(() => ({
    issueTicket,
  }));
  const isPlaying = vi.fn<() => Promise<boolean>>().mockResolvedValue(false);
  const deps = {
    db: env.DB,
    rooms: { getByName: () => ({ ratedEntryStatus: async () => status, isPlaying }) },
    queues: { getByName },
    limiter: { limit },
  };
  const post = (
    gameId = "shogi",
    session: Session | null = { accountId, tokenHash: "test-session", suspension: null },
  ) =>
    ratedTicketResponse(
      new Request(`https://example.com/api/rated/${gameId}/ticket`, {
        method: "POST",
        headers: { "CF-Connecting-IP": "192.0.2.1" },
      }),
      gameId,
      session,
      deps,
    );
  const login = () =>
    env.DB.batch([
      env.DB.prepare("INSERT INTO accounts VALUES (?, 0)").bind(accountId),
      env.DB.prepare("INSERT INTO account_identities VALUES ('google', ?, ?, 0)").bind(
        accountId,
        accountId,
      ),
    ]);
  vi.mocked(isRatedOpen).mockReturnValue(true);
  return { accountId, limit, issueTicket, getByName, post, login, isPlaying };
}

test("開いていないゲームと方式のないゲームはセッションを問わず 404", async () => {
  const { post } = setup();
  vi.mocked(isRatedOpen).mockReset();
  expect((await post("reversi", null)).status).toBe(404);
  vi.mocked(isRatedOpen).mockReturnValue(true);
  expect((await post("gomoku", null)).status).toBe(404);
});

test("セッションを確かめ、接続元の回数を数えてからログイン手段を確かめる", async () => {
  const { post, login, limit, issueTicket } = setup();
  expect((await post("shogi", null)).status).toBe(401);
  expect(limit).not.toHaveBeenCalled();
  const guest = await post();
  expect(guest.status).toBe(403);
  expect(await guest.json()).toEqual({ error: { code: "login_required" } });
  expect(limit).toHaveBeenCalledOnce();
  await login();
  limit.mockResolvedValue({ success: false });
  const limited = await post();
  expect(limit).toHaveBeenCalledWith({ key: "rated-ticket:192.0.2.1" });
  expect(limited.status).toBe(429);
  expect(limited.headers.get("Retry-After")).toBe("60");
  expect(limited.headers.get("Cache-Control")).toBe("no-store");
  expect(issueTicket).not.toHaveBeenCalled();
});

test.each(["playing", "finished"] as const)("印が %s ならルームと状態を返す", async (status) => {
  const { accountId, post, login, issueTicket } = setup(status);
  await login();
  await env.DB.prepare("INSERT INTO rated_entries VALUES (?, ?, 'room', 0)")
    .bind(accountId, status === "playing" ? "reversi" : "shogi")
    .run();
  const response = await post();
  expect(response.status).toBe(409);
  expect(await response.json()).toEqual({
    error: { code: "rated_in_progress" },
    roomId: "room",
    status,
  });
  expect(issueTicket).not.toHaveBeenCalled();
});

test("ほかのゲームの印が finished なら券を出す", async () => {
  const { accountId, post, login, issueTicket } = setup("finished");
  await login();
  await env.DB.prepare("INSERT INTO rated_entries VALUES (?, 'reversi', 'room', 0)")
    .bind(accountId)
    .run();
  const response = await post("shogi");
  expect(response.status).toBe(201);
  expect(issueTicket).toHaveBeenCalledOnce();
});

test("方式ごとの初期値か保存したレートで券を出す", async () => {
  const { accountId, post, login, issueTicket, getByName } = setup();
  await login();
  for (const [gameId, rating] of [
    ["shogi", { rating: 1500, sigma: null, games: 0 }],
    ["four-shogi", { rating: 25, sigma: 25 / 3, games: 0 }],
    ["four-reversi", { rating: 27.5, sigma: 4, games: 8 }],
  ] as const) {
    if (rating.games)
      await env.DB.prepare("INSERT INTO ratings VALUES (?, ?, 27.5, 4, 8, 0)")
        .bind(accountId, gameId)
        .run();
    const response = await post(gameId);
    expect(response.status).toBe(201);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual({ ticket: "abc", waitingRoom: false });
    expect(getByName).toHaveBeenLastCalledWith("rated");
    expect(issueTicket).toHaveBeenLastCalledWith({
      accountId,
      gameId,
      rating,
      session: "test-session",
    });
  }
  issueTicket.mockResolvedValue({ ok: false, error: { code: "rated_closed" } });
  expect((await post()).status).toBe(404);
});

test("利用を止めている人は、回数を数えずに account_suspended で断る", async () => {
  const { accountId, post, login, limit, issueTicket } = setup();
  await login();
  const response = await post("shogi", {
    accountId,
    tokenHash: "test-session",
    suspension: { reason: "harassment", endsAt: null },
  });
  expect(response.status).toBe(403);
  expect(await response.json()).toEqual({ error: { code: "account_suspended" } });
  expect(limit).not.toHaveBeenCalled();
  expect(issueTicket).not.toHaveBeenCalled();
});

test("新しい対局中の印と所在確認に失敗した印はレート戦の券を断る", async () => {
  const { accountId, post, login, isPlaying } = setup();
  await login();
  await env.DB.prepare("INSERT INTO playing_seats VALUES (?, 'playing-room', 'match', ?)")
    .bind(accountId, Date.now())
    .run();
  let response = await post();
  expect(response.status).toBe(409);
  expect(await response.json()).toEqual({
    error: { code: "rated_in_progress" },
    roomId: "playing-room",
    status: "playing",
  });
  expect(isPlaying).not.toHaveBeenCalled();
  // 猶予の 60 秒を過ぎ、所在確認の失敗でも消す 12 時間より新しい印。
  await env.DB.prepare("UPDATE playing_seats SET created_at = ? WHERE account_id = ?")
    .bind(Date.now() - 60 * 60 * 1000, accountId)
    .run();
  isPlaying.mockRejectedValueOnce(new Error("RPC"));
  response = await post();
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({ roomId: "playing-room", status: "playing" });
  response = await post();
  expect(response.status).toBe(201);
  expect(
    await env.DB.prepare("SELECT 1 FROM playing_seats WHERE account_id = ?")
      .bind(accountId)
      .first(),
  ).toBeNull();
});

test("待機中の席がある人にも券を出し、waitingRoom を返す", async () => {
  const { accountId, post, login } = setup();
  await login();
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO open_rooms
      (room_id, game_id, name, settings, status, seats, host_id, open_seats, listed, updated_at)
      VALUES ('ticket-waiting', 'shogi', '待機中', '{}', 'waiting', '[]', ?, 1, 1, 0)`).bind(
      accountId,
    ),
    env.DB.prepare("INSERT INTO open_room_seats VALUES ('ticket-waiting', ?)").bind(accountId),
  ]);
  const response = await post();
  expect(response.status).toBe(201);
  expect(await response.json()).toEqual({ ticket: "abc", waitingRoom: true });
});
