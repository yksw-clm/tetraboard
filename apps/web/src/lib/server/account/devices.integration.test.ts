import { env } from "cloudflare:workers";
import type { EndSessionInput } from "@tetraboard/realtime-api";
import { expect, test, vi } from "vitest";
import { DELETE as deleteOthers } from "../../../routes/api/session/others/+server";
import { DELETE as deleteOne } from "../../../routes/api/session/others/[id]/+server";
import type { SessionSockets } from "../auth/end-session";
import { endOtherSessions, readSessionDevices } from "./devices";
import { LOGIN_SESSION_MAX_AGE_MS, prepareSession, resolveSession, type Session } from "./session";

const db = env.DB;
const now = Date.now();

async function account(member = true) {
  const id = crypto.randomUUID();
  await db.prepare("INSERT INTO accounts VALUES (?, 0)").bind(id).run();
  if (member) {
    await db.prepare("INSERT INTO account_identities VALUES ('google', ?1, ?1, 0)").bind(id).run();
  }
  return id;
}

async function browser(accountId: string, createdAt = now) {
  const request = new Request("https://example.com", {
    headers: { "User-Agent": "iPhone Safari/604.1" },
  });
  const prepared = await prepareSession(
    db,
    request,
    accountId,
    createdAt,
    LOGIN_SESSION_MAX_AGE_MS,
    crypto,
  );
  await prepared.statement.run();
  const { session } = await resolveSession(
    db,
    new Request(request, { headers: { Cookie: prepared.setCookie.split(";")[0]! } }),
    createdAt,
  );
  const id = await db
    .prepare("SELECT id FROM sessions WHERE token_hash = ?")
    .bind(session!.tokenHash)
    .first<string>("id");
  expect(id).toMatch(/^[0-9a-f]{32}$/);
  return { session: session!, id: id! };
}

async function activeHashes(...accounts: string[]) {
  const { results } = await db
    .prepare(
      "SELECT token_hash FROM sessions WHERE account_id IN (SELECT value FROM json_each(?)) ORDER BY token_hash",
    )
    .bind(JSON.stringify(accounts))
    .all<{ token_hash: string }>();
  return results.map(({ token_hash }) => token_hash);
}

function trackSockets() {
  const background: Promise<void>[] = [];
  const room = { endSession: vi.fn<(input: EndSessionInput) => Promise<void>>(async () => {}) };
  const queue = { endSession: vi.fn<(input: EndSessionInput) => Promise<void>>(async () => {}) };
  const sockets = {
    rooms: { getByName: vi.fn<SessionSockets["rooms"]["getByName"]>(() => room) },
    tournaments: env.TOURNAMENT_QUEUE,
    queues: { getByName: vi.fn<SessionSockets["queues"]["getByName"]>(() => queue) },
    waitUntil: (work: Promise<void>) => {
      background.push(work);
    },
  };
  return { room, queue, sockets, background };
}

async function expectFailure(response: Response, status: number, code: string) {
  expect(response.status).toBe(status);
  expect(await response.json()).toEqual({ error: { code } });
}

test("有効な端末だけを最大 10 件返し、今の端末を先頭にし、最終使用時刻と作成時刻で並べる", async () => {
  const member = await account();
  const current = await browser(member, now - 30);
  const others = await Promise.all(
    Array.from({ length: 11 }, (_, offset) => browser(member, now - offset)),
  );
  const renewed = others[4]!;
  await db
    .prepare("UPDATE sessions SET expires_at = ? WHERE token_hash = ?")
    .bind(now + LOGIN_SESSION_MAX_AGE_MS, renewed.session.tokenHash)
    .run();
  await browser(member, now - LOGIN_SESSION_MAX_AGE_MS);
  await browser(await account());

  const list = await readSessionDevices(db, current.session, now);
  expect(list.deviceTotal).toBe(12);
  expect(list.devices.map(({ id }) => id)).toEqual([
    current.id,
    others[0]!.id,
    renewed.id,
    ...others
      .filter((_, index) => index !== 0 && index !== 4)
      .slice(0, 7)
      .map(({ id }) => id),
  ]);
  expect(list.devices[0]).toEqual({
    id: current.id,
    device: "iphone/safari",
    createdAt: now - 30,
    lastUsedAt: now - 30,
    current: true,
  });
  expect(list.devices[2]).toEqual({
    id: renewed.id,
    device: "iphone/safari",
    createdAt: now - 4,
    lastUsedAt: now,
    current: false,
  });
});

test.each([false, true])(
  "指定した範囲だけを消してから、着席中のルームと待ち行列に知らせる（1 つ: %s）",
  async (single) => {
    const member = await account();
    const otherAccount = await account();
    const current = await browser(member);
    const target = await browser(member);
    const remaining = await browser(member);
    const unrelated = await browser(otherAccount);
    const roomId = crypto.randomUUID();
    await db
      .prepare("INSERT INTO rated_entries VALUES (?, 'reversi', ?, 0)")
      .bind(member, roomId)
      .run();

    const { sockets, room, queue, background } = trackSockets();
    const after = [
      current.session.tokenHash,
      unrelated.session.tokenHash,
      ...(single ? [remaining.session.tokenHash] : []),
    ].toSorted();
    const hashesAtRpc: string[][] = [];
    for (const rpc of [room.endSession, queue.endSession]) {
      rpc.mockImplementation(async () => {
        hashesAtRpc.push(await activeHashes(member, otherAccount));
      });
    }
    const response = await endOtherSessions(
      db,
      current.session,
      now,
      sockets,
      single ? target.id : undefined,
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ended: single ? 1 : 2 });
    await Promise.all(background);
    expect(await activeHashes(member, otherAccount)).toEqual(after);
    expect(hashesAtRpc).toEqual([after, after]);
    expect(sockets.rooms.getByName).toHaveBeenCalledExactlyOnceWith(roomId);
    expect(sockets.queues.getByName).toHaveBeenCalledExactlyOnceWith("rated");
    const input = single
      ? { playerId: member, session: target.session.tokenHash }
      : { playerId: member, exceptSession: current.session.tokenHash };
    expect(room.endSession).toHaveBeenCalledExactlyOnceWith(input);
    expect(queue.endSession).toHaveBeenCalledExactlyOnceWith(input);
  },
);

test("他人、期限切れ、存在しない ID は 404 で、今の ID は 400", async () => {
  const member = await account();
  const current = await browser(member);
  const expired = await browser(member, now - LOGIN_SESSION_MAX_AGE_MS - 60_000);
  const unrelated = await browser(await account());
  const remove = (id: string) =>
    deleteOne({
      locals: { session: current.session },
      params: { id },
    } as Parameters<typeof deleteOne>[0]);
  for (const id of [unrelated.id, expired.id, "missing"]) {
    await expectFailure(await remove(id), 404, "not_found");
  }
  await expectFailure(await remove(current.id), 400, "current_session");
  expect(await activeHashes(member, unrelated.session.accountId)).toEqual(
    [current.session.tokenHash, expired.session.tokenHash, unrelated.session.tokenHash].toSorted(),
  );
});

test("本人なしは 401、ゲストは 403", async () => {
  const guest = await browser(await account(false));
  const unauthorized = await deleteOthers({ locals: { session: null } } as Parameters<
    typeof deleteOthers
  >[0]);
  const guestResponse = await deleteOthers({ locals: { session: guest.session } } as Parameters<
    typeof deleteOthers
  >[0]);
  expect(unauthorized.status).toBe(401);
  expect(await unauthorized.json()).toEqual({ error: { code: "unauthorized" } });
  expect(guestResponse.status).toBe(403);
  expect(await guestResponse.json()).toEqual({ error: { code: "login_required" } });
});

test("利用停止中も消せて、残る端末がなければ RPC を呼ばない", async () => {
  const member = await account();
  const current = await browser(member);
  await browser(member);
  const session = {
    ...current.session,
    suspension: { reason: "spam", endsAt: null },
  } satisfies Session;
  const { sockets, background } = trackSockets();
  const response = await endOtherSessions(db, session, now, sockets);
  expect(await response.json()).toEqual({ ended: 1 });
  await Promise.all(background);
  expect(await activeHashes(member)).toEqual([current.session.tokenHash]);

  const idle = trackSockets();
  expect(await (await endOtherSessions(db, session, now, idle.sockets)).json()).toEqual({
    ended: 0,
  });
  expect(idle.background).toEqual([]);
});

test.each([false, true])(
  "今のセッションが期限切れか消えていれば何も消さない（消えている: %s）",
  async (deleted) => {
    const member = await account();
    const current = await browser(member, now - LOGIN_SESSION_MAX_AGE_MS);
    const target = await browser(member);
    if (deleted) {
      await db.prepare("DELETE FROM sessions WHERE id = ?").bind(current.id).run();
    }
    const { sockets, background } = trackSockets();
    for (const id of [undefined, target.id]) {
      await expectFailure(
        await endOtherSessions(db, current.session, now, sockets, id),
        401,
        "unauthorized",
      );
    }
    expect(await activeHashes(member)).toContain(target.session.tokenHash);
    expect(background).toEqual([]);
  },
);
