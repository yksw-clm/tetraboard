import { env } from "cloudflare:workers";
import { skillPolicy } from "@tetraboard/rating/public";
import type { TournamentQueueRpc } from "@tetraboard/realtime-api";
import { expect, test, vi } from "vitest";
import type { Session } from "../account/session";
import { tournamentTicketResponse } from "./ticket";

let nextNumber = 213;

function setup() {
  const number = nextNumber++;
  const now = Date.now();
  const id = crypto.randomUUID();
  const accountId = crypto.randomUUID();
  const session: Session = { accountId, tokenHash: "test-session", suspension: null };
  const limit = vi.fn<RateLimit["limit"]>(async () => ({ success: true }));
  const issueTicket = vi
    .fn<TournamentQueueRpc["issueTicket"]>()
    .mockResolvedValue({ ok: true, value: { ticket: "abc" } });
  const getByName = vi.fn<(name: string) => Pick<TournamentQueueRpc, "issueTicket">>(() => ({
    issueTicket,
  }));
  const deps = {
    db: env.DB,
    rooms: { getByName: () => ({ isPlaying: async () => false }) },
    queues: { getByName },
    limiter: { limit },
  };
  const post = (current: Session | null = session) =>
    tournamentTicketResponse(
      new Request(`https://example.com/api/tournaments/${number}/ticket`, {
        method: "POST",
        headers: { "CF-Connecting-IP": "192.0.2.1" },
      }),
      String(number),
      current,
      deps,
    );
  const tournament = (
    startsAt = now - 1000,
    endsAt = now + 3_600_000,
    cancelledAt: number | null = null,
  ) =>
    env.DB.prepare(`INSERT INTO tournaments
      (id,number,game_id,kind,starts_at,ends_at,settings,cancelled_at,created_at)
      VALUES (?,?,'four-shogi','special',?,?,'{"timeControl":{"mainMs":0,"byoyomiMs":30000}}',?,0)`)
      .bind(id, number, startsAt, endsAt, cancelledAt)
      .run();
  return { now, id, accountId, session, post, limit, issueTicket, getByName, tournament };
}

test("セッションと停止を先に確かめ、接続元の上限で断る", async () => {
  const { post, session, limit, issueTicket } = setup();
  expect((await post(null)).status).toBe(401);
  const suspended = await post({ ...session, suspension: { reason: "harassment", endsAt: null } });
  expect(suspended.status).toBe(403);
  expect(await suspended.json()).toEqual({ error: { code: "account_suspended" } });
  expect(limit).not.toHaveBeenCalled();
  limit.mockResolvedValue({ success: false });
  const limited = await post();
  expect(limited.status).toBe(429);
  expect(limited.headers.get("Retry-After")).toBe("60");
  expect(limit).toHaveBeenCalledWith({ key: "tournament-ticket:192.0.2.1" });
  expect(issueTicket).not.toHaveBeenCalled();
});

test.each(["upcoming", "closed", "cancelled", "missing"])(
  "%s の大会には券を出さない",
  async (state) => {
    const { now, tournament, post, issueTicket } = setup();
    if (state === "upcoming") await tournament(now + 60_000);
    if (state === "closed") await tournament(now - 590_000, now + 5_000);
    if (state === "cancelled") await tournament(undefined, undefined, now);
    const response = await post();
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: { code: "tournament_closed" } });
    expect(issueTicket).not.toHaveBeenCalled();
  },
);

test("ほかの対局を指しているときはルーム ID を返す", async () => {
  const { accountId, tournament, post, issueTicket } = setup();
  await tournament();
  await env.DB.prepare("INSERT INTO playing_seats VALUES (?, 'playing-room', 'match', ?)")
    .bind(accountId, Date.now())
    .run();
  const response = await post();
  expect(response.status).toBe(409);
  expect(await response.json()).toEqual({
    error: { code: "playing_elsewhere" },
    roomId: "playing-room",
  });
  expect(issueTicket).not.toHaveBeenCalled();
});

test("ゲストにも初期値で券を出し、待機中の席を知らせる", async () => {
  const { id, accountId, tournament, post, getByName, issueTicket } = setup();
  await tournament();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts VALUES (?, 0)").bind(accountId),
    env.DB.prepare(`INSERT INTO open_rooms
      (room_id, game_id, name, settings, status, seats, host_id, open_seats, listed, updated_at)
      VALUES ('ticket-waiting', 'four-shogi', '待機中', '{}', 'waiting', '[]', ?, 1, 1, 0)`).bind(
      accountId,
    ),
    env.DB.prepare("INSERT INTO open_room_seats VALUES ('ticket-waiting', ?)").bind(accountId),
  ]);
  const response = await post();
  expect(response.status).toBe(201);
  expect(await response.json()).toEqual({ ticket: "abc", tournamentId: id, waitingRoom: true });
  expect(getByName).toHaveBeenCalledWith(id);
  expect(issueTicket).toHaveBeenCalledWith(
    expect.objectContaining({
      tournament: expect.objectContaining({ id, gameId: "four-shogi" }),
      accountId,
      session: "test-session",
      mu: skillPolicy.mu,
      addressKey: "37fcff24bf62035b",
    }),
  );
});
