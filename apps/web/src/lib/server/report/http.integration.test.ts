import { env } from "cloudflare:workers";
import { expect, test } from "vitest";
import { reportResponse } from "./http";

const reporterId = "viewer";
const session = { accountId: reporterId };
const roomId = "0000000001";
const anotherRoomId = "0000000002";
const name = "待ち合わせ";
const gameId = "four-reversi";
const hour = 3_600_000;

const roomName = (id = roomId) => ({ kind: "room_name", roomId: id });
const account = (accountId: string, id = roomId) => ({ kind: "account", roomId: id, accountId });

function post(body: unknown) {
  return new Request("https://example.com/api/reports", {
    method: "POST",
    headers: { "Content-Type": "application/json", "CF-Connecting-IP": "192.0.2.1" },
    body: JSON.stringify(body),
  });
}

function deps() {
  let id = 0;
  const limiter = {
    keys: [] as string[],
    success: true,
    async limit({ key }: { key: string }) {
      limiter.keys.push(key);
      return { success: limiter.success };
    },
  };
  return {
    db: env.DB,
    rooms: env.GAME_ROOM,
    limiter,
    now: () => 2 * hour,
    newId: () => `report-${++id}`,
  };
}

async function expectResponse(response: Response, status: number, code?: string) {
  expect(response.status).toBe(status);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(await response.json()).toEqual(code ? { error: { code } } : { status: "accepted" });
}

test("体とセッションを対象より先に確かめる", async () => {
  for (const body of [
    [],
    { target: null, reason: "other" },
    { target: roomName("invalid"), reason: "other" },
    { target: { kind: "unknown", roomId }, reason: "other" },
    { target: { kind: "account", roomId }, reason: "other" },
    { target: roomName(), reason: "harassment" },
    { target: roomName(), reason: "spam", note: null },
    { target: roomName(), reason: "spam", note: "a".repeat(201) },
  ]) {
    await expectResponse(await reportResponse(post(body), null, deps()), 400, "invalid_request");
  }
  const malformed = new Request("https://example.com/api/reports", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{",
  });
  const malformedResponse = await reportResponse(malformed, null, deps());
  expect(malformedResponse.status).toBe(400);
  expect(await malformedResponse.json()).toEqual({ error: { code: "invalid_request" } });
  await expectResponse(
    await reportResponse(post({ target: roomName(), reason: "other" }), null, deps()),
    401,
    "unauthenticated",
  );
});

test("観戦者がルーム名と着席者を通報でき、重複を除いて 1 時間に 5 件まで保存する", async () => {
  const options = deps();
  const send = (target: object, reason = "other", note?: string) =>
    reportResponse(post({ target, reason, note }), session, options);
  await expectResponse(await send(roomName("0000000999")), 404, "target_not_found");
  await expectResponse(await send(account(reporterId)), 400, "cannot_report_self");

  for (const id of [roomId, anotherRoomId]) {
    const room = env.GAME_ROOM.getByName(id);
    expect((await room.create({ roomId: id, name, gameId, hostId: "player0" })).ok).toBe(true);
    const count = id === roomId ? 4 : 1;
    for (let seat = 0; seat < count; seat++) {
      expect((await room.join({ playerId: `player${seat}`, seat })).ok).toBe(true);
    }
  }
  await expectResponse(await send(account("absent")), 404, "target_not_found");
  await expectResponse(await send(roomName(), "spam", " 前\r\n後 "), 201);
  await expectResponse(await send(roomName(), "other"), 200);
  await expectResponse(await send(account("player0"), "harassment"), 201);

  const { results } = await env.DB.prepare("SELECT * FROM reports ORDER BY id").all();
  const common = {
    reporter_id: reporterId,
    room_id: roomId,
    game_id: gameId,
    status: "open",
    action_id: null,
    handled_at: null,
    created_at: 2 * hour,
  };
  expect(results).toEqual([
    {
      ...common,
      id: "report-1",
      target_kind: "room_name",
      target_id: roomId,
      target_account_id: null,
      snapshot: JSON.stringify({ name, gameId, status: "waiting", hostId: "player0" }),
      reason: "spam",
      note: "前\n後",
      dedup_key: `room_name:${roomId}`,
    },
    {
      ...common,
      id: "report-3",
      target_kind: "account",
      target_id: "player0",
      target_account_id: "player0",
      snapshot: JSON.stringify({ seat: 0, roomName: name, gameId, status: "waiting" }),
      reason: "harassment",
      note: null,
      dedup_key: `account:${roomId}:player0`,
    },
  ]);
  for (const id of ["player1", "player2"]) {
    await expectResponse(await send(account(id)), 201);
  }
  const pending = await Promise.all([send(account("player3")), send(roomName(anotherRoomId))]);
  pending.sort((a, b) => a.status - b.status);
  const [accepted, limited] = pending;
  await expectResponse(accepted!, 201);
  expect(limited!.headers.get("Retry-After")).toBe("3600");
  await expectResponse(limited!, 429, "report_limit");
  await expectResponse(await send(roomName()), 200);
  expect(await env.DB.prepare("SELECT COUNT(*) AS count FROM reports").first("count")).toBe(5);

  options.now = () => 3 * hour;
  await expectResponse(await send(account("player0", anotherRoomId)), 201);
});

test("接続元ごとの上限を超えたら、ルームを読まずに 429 を返す", async () => {
  const options = deps();
  options.limiter.success = false;
  const response = await reportResponse(
    post({ target: roomName("0000000998"), reason: "other" }),
    session,
    options,
  );
  expect(response.headers.get("Retry-After")).toBe("60");
  // ルームがなくても 404 にならないので、ルームより先に確かめている。
  await expectResponse(response, 429, "report_limit");
  expect(options.limiter.keys).toEqual(["report:192.0.2.1"]);
});
