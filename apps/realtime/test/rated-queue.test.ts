import { evictDurableObject, runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { ratedQueueSettings } from "@tetraboard/rating/public";
import {
  ratedQueueClose,
  TICKET_PROTOCOL,
  type MatchQueueRpc,
  type RatedQueueMessage,
  type GameRoomRpc,
} from "@tetraboard/realtime-api";
import { afterEach, assert, beforeEach, expect, onTestFinished, test, vi } from "vitest";
import { playingSeatStaleMs, resolvePlayingSeats } from "@tetraboard/playing-seats";
import { ratedEntryGraceMs, resolveRatedEntries } from "@tetraboard/rating-store";
import { findGame } from "../src/games.ts";
import { saveProgress, type Player } from "../src/rated/storage.ts";
import { MatchQueue } from "../src/rated/match-queue.ts";
import { GameRoom } from "../src/room/game-room.ts";
import { START_SWITCH_NAME } from "../src/start-switch.ts";
import { handleRequest } from "../src/ws-route.ts";
import { readAlarm, runAlarmLikeProduction } from "./alarm.ts";
import { snapshot, connect, pendingPlayer } from "./rated-room-fixture.ts";
import { ticketProtocolHeaders } from "./socket-headers.ts";
import { waitWithFrozenDate } from "./wait.ts";

const openGames = vi.hoisted(() => {
  vi.resetModules();
  return new Set(["reversi", "shogi", "gomoku", "four-reversi", "four-shogi"]);
});
vi.mock("@tetraboard/rating/public", async (importOriginal) => {
  return {
    ...(await importOriginal<typeof import("@tetraboard/rating/public")>()),
    ratedOpenGames: [...openGames],
    isRatedOpen: (id: string) => openGames.has(id),
  };
});

// 待ち行列の試しでは、リバーシを段のない 2 人用のゲーム（CPU で埋めない）として扱う。
vi.mock("../src/games.ts", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/games.ts")>();
  const { ratedCpu: _ratedCpu, ...reversi } = original.findGame("reversi")!;
  return {
    ...original,
    findGame: (id: string) => (id === "reversi" ? reversi : original.findGame(id)),
  };
});

let queue: DurableObjectStub & MatchQueueRpc;
let prefix: string;
const startSwitch = () => exports.StartSwitch.getByName(START_SWITCH_NAME);
const room = (roomId: string): DurableObjectStub & GameRoomRpc =>
  exports.GameRoom.getByName(roomId);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });

  prefix = crypto.randomUUID();
  queue = exports.MatchQueue.getByName(prefix);
});

function playingEntries() {
  return env.DB.prepare(
    "SELECT account_id FROM playing_seats WHERE account_id LIKE ? ORDER BY account_id",
  )
    .bind(prefix + "%")
    .all<{ account_id: string }>()
    .then((r) => r.results);
}

function entries() {
  return env.DB.prepare(
    "SELECT account_id,room_id FROM rated_entries WHERE account_id LIKE ? ORDER BY account_id",
  )
    .bind(prefix + "%")
    .all<{ account_id: string; room_id: string }>()
    .then((r) => r.results);
}

afterEach(async () => {
  vi.restoreAllMocks();
  await startSwitch().resume();
  for (const { account_id, room_id } of await entries()) {
    const status = await room(room_id).ratedEntryStatus({ accountId: account_id });
    assert(status === "playing" || status === "finished", status);
  }
  vi.useRealTimers();
});

async function ticket(id: string, gameId = "reversi", rating = 1600, session?: string) {
  const result = await queue.issueTicket({
    gameId,
    accountId: prefix + id,
    ...(session === undefined ? {} : { session }),
    rating: { rating, sigma: null, games: 5 },
  });
  assert(result.ok, JSON.stringify(result));
  return result.value.ticket;
}

function fetchTicket(token: string, gameId = "reversi") {
  return queue.fetch("https://example.com/ws/rated/" + gameId, {
    headers: {
      Upgrade: "websocket",
      ...ticketProtocolHeaders(token),
    },
  });
}

async function join(id: string, gameId = "reversi", token?: string) {
  const { webSocket: ws } = await fetchTicket(token ?? (await ticket(id, gameId)), gameId);
  assert(ws);
  const messages: RatedQueueMessage[] = [];
  ws.addEventListener("message", (event) => {
    messages.push(JSON.parse(String(event.data)));
  });
  const closed = new Promise<CloseEvent>((resolve) => ws.addEventListener("close", resolve));
  ws.accept();
  onTestFinished(() => ws.close());
  return { ws, messages, closed };
}

function rows() {
  return runInDurableObject(queue, (_, ctx) =>
    ctx.storage.sql.exec<Player & { seq: number }>("SELECT * FROM players ORDER BY seq").toArray(),
  );
}

async function tick() {
  vi.setSystemTime(Date.now() + 1);
  expect(await runAlarmLikeProduction(queue)).toBe(true);
}

async function match() {
  const a = await join("a"),
    b = await join("b");
  await tick();
  const [first, second] = await rows();
  assert(first?.room_id);
  const roomId = first.room_id;
  expect(second?.room_id).toBe(roomId);
  await Promise.all([a.closed, b.closed]);
  expect(a.messages).toEqual([
    { type: "waiting", others: 0, paused: false, cpuFill: false },
    { type: "waiting", others: 1, paused: false, cpuFill: false },
    { type: "matched", roomId },
  ]);
  expect(b.messages).toEqual([
    { type: "waiting", others: 1, paused: false, cpuFill: false },
    { type: "matched", roomId },
  ]);
  expect(await entries()).toEqual(
    ["a", "b"].map((id) => ({ account_id: prefix + id, room_id: roomId })),
  );
  return roomId;
}

test("券はゲームを確かめて 60 秒、1 回だけ受け付ける", async () => {
  expect(
    await queue.issueTicket({
      accountId: "a",
      gameId: "gomoku",
      rating: { rating: 0, sigma: null, games: 0 },
    }),
  ).toEqual({ ok: false, error: { code: "rated_closed" } });
  expect((await fetchTicket(await ticket("a"), "shogi")).status).toBe(401);
  const token = await ticket("a");
  await join("a", "reversi", token);
  expect((await fetchTicket(token)).status).toBe(401);
  const expired = await ticket("b");
  vi.setSystemTime(Date.now() + 60_000);
  expect((await fetchTicket(expired)).status).toBe(401);
});

function fetchWorkerSocket(path: string, token?: string) {
  const headers = {
    Upgrade: "websocket",
    ...(token === undefined ? {} : ticketProtocolHeaders(token)),
  };
  return handleRequest(new Request(`https://example.com${path}`, { headers }), {
    limiter: { limit: async () => ({ success: true }) },
    rooms: exports.GameRoom,
    queues: { getByName: () => queue },
  });
}

test("Worker から待ち行列につながる", async () => {
  const path = "/ws/rated/reversi";
  const token = await ticket("a");
  const response = await fetchWorkerSocket(path, token);
  expect(response.status).toBe(101);
  expect(response.headers.get("Sec-WebSocket-Protocol")).toBe(TICKET_PROTOCOL);
  const ws = response.webSocket;
  assert(ws);
  const message = new Promise<MessageEvent>((resolve) =>
    ws.addEventListener("message", resolve, { once: true }),
  );
  ws.accept();
  onTestFinished(() => ws.close());
  expect(JSON.parse(String((await message).data))).toEqual({
    type: "waiting",
    others: 0,
    paused: false,
    cpuFill: false,
  });
  expect((await fetchWorkerSocket(path, token)).status).toBe(401);
  const expired = await ticket("b");
  vi.setSystemTime(Date.now() + 60_000);
  expect((await fetchWorkerSocket(path, expired)).status).toBe(401);
});

test("クエリだけの待ち行列の券は 401 になり、サブプロトコルでまだ使える", async () => {
  const token = await ticket("a");
  const rejected = await fetchWorkerSocket(`/ws/rated/reversi?ticket=${token}`);
  expect(rejected.status).toBe(401);
  const accepted = await fetchWorkerSocket("/ws/rated/reversi", token);
  expect(accepted.status).toBe(101);
  const ws = accepted.webSocket;
  assert(ws);
  ws.accept();
  onTestFinished(() => ws.close());
});

test("休止後も指定のセッションと旧版の接続を閉じ、待ち行列では切断として扱う", async () => {
  const player = await join("a", "reversi", await ticket("a", "reversi", 1600, "current"));
  const other = await join("b", "shogi", await ticket("b", "shogi", 1600, "current"));
  const legacy = await join("c", "reversi");
  await evictDurableObject(queue);

  await queue.endSession({ playerId: prefix + "a", session: "old" });
  expect((await rows()).find((row) => row.account_id === prefix + "a")?.disconnected_at).toBeNull();

  const close = { code: 4009, reason: "session_ended" };
  await queue.endSession({ playerId: prefix + "a", session: "current" });
  expect(await player.closed).toMatchObject(close);
  await queue.endSession({ playerId: prefix + "c", session: "old", reason: "session_changed" });
  expect(await legacy.closed).toMatchObject({ code: 4010, reason: "session_changed" });
  expect(await rows()).toMatchObject([
    { account_id: prefix + "a", state: "waiting", disconnected_at: Date.now() },
    { account_id: prefix + "b", state: "waiting", disconnected_at: null },
    { account_id: prefix + "c", state: "waiting", disconnected_at: Date.now() },
  ]);
  expect(other.ws.readyState).toBe(WebSocket.OPEN);
  await queue.endSession({ playerId: prefix + "b", reason: "account_suspended" });
  expect(await other.closed).toMatchObject({ code: 4008, reason: "account_suspended" });
  expect((await rows()).find((row) => row.account_id === prefix + "b")?.disconnected_at).toBe(
    Date.now(),
  );
});

test("終了したセッションの待ち行列の券を消す", async () => {
  const ended = await ticket("a", "reversi", 1600, "ending");
  const other = await ticket("a", "reversi", 1600, "other");
  const legacy = await ticket("a");
  const unrelated = await ticket("b", "shogi", 1600, "ending");

  await queue.endSession({ playerId: prefix + "a", session: "ending" });
  expect((await fetchTicket(ended)).status).toBe(401);
  await join("a", "reversi", other);
  await join("b", "shogi", unrelated);
  const remaining = await ticket("a", "reversi", 1600, "other");
  await queue.endSession({ playerId: prefix + "a" });
  expect((await fetchTicket(legacy)).status).toBe(401);
  expect((await fetchTicket(remaining)).status).toBe(401);
});

test.each(["current", "other", undefined])(
  "今のセッションを除いて待ち行列の接続と未使用の券を閉じる（接続: %s）",
  async (session) => {
    const player = await join("a", "reversi", await ticket("a", "reversi", 1600, session));
    const keep = await ticket("a", "reversi", 1600, "current");
    const remove = await ticket("a", "reversi", 1600, "other");
    const removeLegacy = await ticket("a");
    await queue.endSession({ playerId: prefix + "a", exceptSession: "current" });
    const kept = session === "current";
    const close = kept ? null : await player.closed;
    expect(close && { code: close.code, reason: close.reason }).toEqual(
      kept ? null : { code: 4009, reason: "session_ended" },
    );
    expect(player.ws.readyState).toBe(kept ? WebSocket.OPEN : WebSocket.CLOSED);
    expect((await rows())[0]?.disconnected_at).toBe(kept ? null : Date.now());
    expect((await fetchTicket(remove)).status).toBe(401);
    expect((await fetchTicket(removeLegacy)).status).toBe(401);
    await join("a", "reversi", keep);
  },
);

test("ルームの開始で行が消え、組む前の券は断る", async () => {
  queue = exports.MatchQueue.getByName("rated");
  const old = await ticket("a");
  const id = await match();
  const game = room(id);
  expect((await snapshot(game)).rated?.seats).toEqual(
    Array.from({ length: 2 }, () => ({ rating: 1500, games: 0, record: { matches: 0, wins: 0 } })),
  );
  const again = await join("a");
  await again.closed;
  expect(again.messages).toEqual([{ type: "matched", roomId: id }]);
  for (const p of ["a", "b"]) await connect(game, prefix + p);
  const { startsAt } = await snapshot(game);
  assert(startsAt);
  vi.setSystemTime(startsAt);
  await runAlarmLikeProduction(game);
  expect(await rows()).toEqual([]);
  const stale = await join("a", "reversi", old);
  expect(await stale.closed).toMatchObject({
    code: ratedQueueClose.rated_in_progress,
  });
  expect(stale.messages).toEqual([{ type: "rated_in_progress", roomId: id, status: "playing" }]);
});

test("取りやめで戻す人の順番だけを残し、90 秒たつと知らせを待たない", async () => {
  const id = await match();
  await room(id).leave({ playerId: prefix + "a" });
  await runAlarmLikeProduction(room(id));
  await queue.ratedAborted({ roomId: id, returnees: [prefix + "b"] });
  expect(await rows()).toMatchObject([{ seq: 2, state: "waiting", disconnected_at: Date.now() }]);
  await queue.ratedStarted({ roomId: id });
  expect(await rows()).toHaveLength(1);
  await join("c");
  await join("d");
  await tick();
  const other = (await entries())[0]?.room_id;
  assert(other);
  vi.setSystemTime(Date.now() + 90_000);
  await runAlarmLikeProduction(room(other));
  await tick();
  expect(await rows()).toEqual([]);
});

test("同じゲームは置き換え、別のゲームでは並び直し、cancel で抜ける", async () => {
  const a = await join("a");
  const b = await join("a");
  expect(await a.closed).toMatchObject({ code: 4001, reason: "replaced" });
  expect(await rows()).toMatchObject([{ seq: 1 }]);
  const c = await join("a", "shogi");
  expect(await b.closed).toMatchObject({ reason: "switched_game" });
  expect(await rows()).toMatchObject([{ seq: 2, game_id: "shogi" }]);
  c.ws.send("cancel");
  expect(await c.closed).toMatchObject({ reason: "cancelled" });
  expect(await rows()).toEqual([]);
});

test("心拍の途絶から 45 秒は順番を保つ", async () => {
  const a = await join("a");
  await tick();
  vi.setSystemTime(Date.now() + 45_000);
  await tick();
  expect(await a.closed).toMatchObject({ reason: "heartbeat_timeout" });
  vi.setSystemTime(Date.now() + 44_999);
  const b = await join("a");
  expect(await rows()).toMatchObject([{ seq: 1, disconnected_at: null }]);
  b.ws.close();
  await tick();
  vi.setSystemTime(Date.now() + 45_000);
  await tick();
  expect(await rows()).toEqual([]);
});

test("退会した人だけを外し、書いた印を消す", async () => {
  await env.DB.prepare("INSERT INTO deleted_accounts (account_id,deleted_at) VALUES (?,0)")
    .bind(prefix + "b")
    .run();
  await join("a");
  const b = await join("b");
  await tick();
  expect(await b.closed).toMatchObject({ reason: "account_deleted" });
  expect(await rows()).toMatchObject([{ seq: 1, state: "waiting" }]);
  expect(await entries()).toEqual([]);
  expect(await playingEntries()).toEqual([]);
});

test.each([
  ["期限なし", null],
  ["期限の前", 60_000],
])("利用を止めている人（%s）は退会の人と同じに外す", async (_, endsIn) => {
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare("INSERT OR IGNORE INTO accounts (id, created_at) VALUES (?, 0)").bind(
      prefix + "b",
    ),
    env.DB.prepare(
      "INSERT INTO account_suspensions (account_id, reason, starts_at, ends_at, admin_id) VALUES (?, 'other', 0, ?, 'admin')",
    ).bind(prefix + "b", endsIn === null ? null : now + endsIn),
  ]);
  onTestFinished(async () => {
    await env.DB.prepare("DELETE FROM accounts WHERE id = ?")
      .bind(prefix + "b")
      .run();
  });
  await join("a");
  const b = await join("b");
  await tick();
  expect(await b.closed).toMatchObject({ reason: "account_deleted" });
  expect(await rows()).toMatchObject([{ seq: 1, state: "waiting" }]);
  expect(await entries()).toEqual([]);
  expect(await playingEntries()).toEqual([]);
});

test("止めた期間が過ぎた人は組む", async () => {
  await env.DB.batch([
    env.DB.prepare("INSERT OR IGNORE INTO accounts (id, created_at) VALUES (?, 0)").bind(
      prefix + "b",
    ),
    env.DB.prepare(
      "INSERT INTO account_suspensions (account_id, reason, starts_at, ends_at, admin_id) VALUES (?, 'other', 0, ?, 'admin')",
    ).bind(prefix + "b", Date.now()),
  ]);
  onTestFinished(async () => {
    await env.DB.prepare("DELETE FROM accounts WHERE id = ?")
      .bind(prefix + "b")
      .run();
  });
  await join("a");
  await join("b");
  await tick();
  expect((await entries()).length).toBe(2);
});

test("参加と cancel を待っている人に知らせる", async () => {
  const a = await join("a");
  const b = await join("b");
  await expect
    .poll(() => a.messages.at(-1))
    .toEqual({ type: "waiting", others: 1, paused: false, cpuFill: false });
  b.ws.send("cancel");
  expect(await b.closed).toMatchObject({ reason: "cancelled" });
  await expect
    .poll(() => a.messages.at(-1))
    .toEqual({ type: "waiting", others: 0, paused: false, cpuFill: false });
});

test("スイッチで止めている間は 30 秒待つ", async () => {
  await startSwitch().pause(Date.now() + 60_000);
  const a = await join("a");
  const b = await join("b");
  await tick();
  expect(await readAlarm(queue)).toBe(Date.now() + 30_000);
  expect(await entries()).toEqual([]);
  for (const { messages } of [a, b]) {
    await expect
      .poll(() => messages.at(-1))
      .toEqual({ type: "waiting", others: 1, paused: true, cpuFill: false });
  }
  await startSwitch().resume();
  vi.setSystemTime(Date.now() + 30_000);
  await tick();
  expect(await rows()).toMatchObject([{ state: "matched" }, { state: "matched" }]);
  await Promise.all([a.closed, b.closed]);
  for (const { messages } of [a, b]) expect(messages.at(-1)).toMatchObject({ type: "matched" });
});

// 組を決めた直後の状態を作る。印を書き始める前に割り込む操作もここで試す。
async function reserve() {
  const a = await join("a");
  const b = await join("b");
  const id = crypto.randomUUID();
  const accountIds = [prefix + "a", prefix + "b"];
  await runInDurableObject(queue, (_, { storage }) => {
    storage.sql.exec("UPDATE players SET state='matching',room_id=?", id);
    saveProgress(storage.sql, id, {
      step: "entries",
      gameId: "reversi",
      settings: ratedQueueSettings.reversi.settings,
      accountIds,
    });
  });
  return { id, a, b, accountIds };
}

test("rated_entries だけが残った組は、起き直して全員の印を書いてから成立する", async () => {
  const { id, accountIds } = await reserve();
  await env.DB.batch(
    accountIds.map((account) =>
      env.DB.prepare("INSERT INTO rated_entries VALUES (?, 'reversi', ?, 0)").bind(account, id),
    ),
  );
  await env.DB.prepare("INSERT INTO accounts(id,created_at) VALUES (?,0)")
    .bind(prefix + "a")
    .run();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO ratings VALUES (?, 'reversi', 1750, NULL, 12, 0)").bind(
      prefix + "a",
    ),
    env.DB.prepare(`
      INSERT INTO match_tallies VALUES
        (?1, 'reversi', 'all', 42, 12, 0, 1, 1, NULL),
        (?1, 'reversi', '2026-12', 5, 2, 0, 1, 1, NULL)
    `).bind(prefix + "a"),
  ]);
  await evictDurableObject(queue);
  await tick();
  expect(await rows()).toMatchObject([
    { state: "matched", room_id: id },
    { state: "matched", room_id: id },
  ]);
  const game = room(id);
  const expected = [
    { rating: 1750, games: 12, record: { matches: 42, wins: 12 } },
    { rating: 1500, games: 0, record: { matches: 0, wins: 0 } },
  ];
  expect((await snapshot(game)).rated?.seats).toEqual(expected);
  await env.DB.prepare(
    "UPDATE match_tallies SET matches = 43 WHERE account_id = ? AND period = 'all'",
  )
    .bind(prefix + "a")
    .run();
  await evictDurableObject(game);
  expect((await snapshot(game)).rated?.seats).toEqual(expected);
  expect(await formationSeats(id)).toEqual(
    accountIds.map((account_id) => ({ account_id, created_at: Date.now(), match_id: "" })),
  );
});

async function formationSeats(roomId: string) {
  const { results } = await env.DB.prepare(
    "SELECT account_id, created_at, match_id FROM playing_seats WHERE room_id = ? ORDER BY account_id",
  )
    .bind(roomId)
    .all<{ account_id: string; created_at: number; match_id: string }>();
  return results;
}

function ratedInput(roomId: string, accountIds: string[]) {
  return {
    roomId,
    gameId: "reversi",
    settings: ratedQueueSettings.reversi.settings,
    seats: accountIds.map((playerId) => ({
      kind: "human" as const,
      playerId,
      rating: 1500,
      sigma: null,
      games: 0,
    })),
  };
}

test("create から起き直すと、別ルームで対局中の人に知らせて残りを待ち行列に戻す", async () => {
  const { id, a, b, accountIds } = await reserve();
  const otherRoom = crypto.randomUUID();
  const [blocked, waiting] = accountIds as [string, string];
  assert((await room(otherRoom).createRated(ratedInput(otherRoom, [blocked, prefix + "c"]))).ok);
  await env.DB.batch([
    ...accountIds.map((accountId) =>
      env.DB.prepare("INSERT INTO rated_entries VALUES (?, 'reversi', ?, ?)").bind(
        accountId,
        id,
        Date.now(),
      ),
    ),
    env.DB.prepare("INSERT INTO playing_seats VALUES (?, ?, '', 0)").bind(blocked, otherRoom),
    env.DB.prepare("INSERT INTO playing_seats VALUES (?, ?, '', 0)").bind(waiting, id),
  ]);
  await runInDurableObject(queue, (_, { storage }) => {
    saveProgress(storage.sql, id, {
      step: "create",
      input: ratedInput(id, accountIds),
      attempts: 1,
    });
  });
  await evictDurableObject(queue);
  await tick();
  expect(await a.closed).toMatchObject({ reason: "rated_in_progress" });
  expect(a.messages.at(-1)).toEqual({
    type: "rated_in_progress",
    roomId: otherRoom,
    status: "playing",
  });
  await expect.poll(() => b.messages.at(-1)).toMatchObject({ type: "waiting" });
  expect(await rows()).toMatchObject([{ account_id: waiting, state: "waiting", room_id: null }]);
  expect(await entries()).toEqual([]);
  expect(await formationSeats(id)).toEqual([]);
  expect(await formationSeats(otherRoom)).toHaveLength(1);
  expect(
    await runInDurableObject(queue, (_, { storage }) =>
      storage.sql.exec("SELECT * FROM groups_pending").toArray(),
    ),
  ).toEqual([]);
});

test("createRated を呼ぶ前に残っていた組の印の時刻を更新する", async () => {
  const { id, accountIds } = await reserve();
  const old = Date.now() - 60_000;
  await env.DB.batch(
    accountIds.flatMap((accountId) => [
      env.DB.prepare("INSERT INTO rated_entries VALUES (?, 'reversi', ?, ?)").bind(
        accountId,
        id,
        old,
      ),
      env.DB.prepare("INSERT INTO playing_seats VALUES (?, ?, '', ?)").bind(accountId, id, old),
    ]),
  );
  await evictDurableObject(queue);
  const createRated = GameRoom.prototype.createRated;
  const create = vi.spyOn(GameRoom.prototype, "createRated").mockImplementation(async function (
    this: GameRoom,
    input,
  ) {
    expect(await formationSeats(id)).toEqual(
      accountIds.map((account_id) => ({ account_id, created_at: Date.now(), match_id: "" })),
    );
    return createRated.call(this, input);
  });
  await tick();
  expect(create).toHaveBeenCalledTimes(1);
  expect(await rows()).toMatchObject([{ state: "matched" }, { state: "matched" }]);
});

test.each([false, true])(
  "isPlaying の例外を記録し、12 時間を過ぎた印だけ消す (%s)",
  async (stale) => {
    const roomId = crypto.randomUUID();
    const accountId = prefix + "a";
    const createdAt = Date.now() - playingSeatStaleMs - (stale ? 1 : 0);
    await env.DB.prepare("INSERT INTO playing_seats VALUES (?, ?, 'match', ?)")
      .bind(accountId, roomId, createdAt)
      .run();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const live = await resolvePlayingSeats(env.DB, [accountId], {
      now: Date.now(),
      askRoom: async () => {
        throw new Error("届かない");
      },
    });
    expect(live.get(accountId)).toEqual(stale ? undefined : { roomId, createdAt });
    expect(await formationSeats(roomId)).toHaveLength(stale ? 0 : 1);
    expect(log).toHaveBeenCalledExactlyOnceWith({ event: "playing_seat_check_failed", roomId });
  },
);

test("組んでいる間の別ゲームへの接続を断り、cancel した人は成立後に退室する", async () => {
  const { id, a } = await reserve();
  const other = await join("a", "shogi");
  expect(await other.closed).toMatchObject({ reason: "matching" });
  a.ws.send("cancel");
  expect(await a.closed).toMatchObject({ reason: "cancelled" });
  await tick();
  expect((await snapshot(room(id))).rated?.aborted).toBe(true);
  await runAlarmLikeProduction(room(id));
  expect(await entries()).toEqual([]);
  expect(await playingEntries()).toEqual([]);
});

test("成立のあとに届いた cancel で退室し、相手を元の順に戻す", async () => {
  queue = exports.MatchQueue.getByName("rated");
  const { id } = await reserve();
  const [, opponent] = await rows();
  assert(opponent);
  await runInDurableObject(queue, async (instance: MatchQueue, ctx) => {
    const socket = ctx
      .getWebSockets()
      .find((ws) => ws.deserializeAttachment().accountId === prefix + "a");
    assert(socket);
    await instance.alarm();
    expect(socket.readyState).not.toBe(WebSocket.OPEN);
    // 成立を知らせて閉じた接続から、先に送られていた cancel が届く。
    await instance.webSocketMessage(socket, "cancel");
  });
  const game = room(id);
  await connect(game, prefix + "b");
  await tick();
  expect((await snapshot(game)).rated?.aborted).toBe(true);
  await runAlarmLikeProduction(game);
  expect(await entries()).toEqual([]);
  expect(await rows()).toMatchObject([
    { account_id: prefix + "b", seq: opponent.seq, state: "waiting", disconnected_at: Date.now() },
  ]);
  const { ws, closed } = await join("b");
  ws.send("cancel");
  await closed;
});

test("組んだあとに停止されたら、cancel の行だけを消して印を片付ける", async () => {
  const { a } = await reserve();
  await startSwitch().pause(Date.now() + 60_000);
  a.ws.send("cancel");
  await a.closed;
  await tick();
  expect(await rows()).toMatchObject([{ state: "waiting", seq: 2 }]);
  expect(await entries()).toEqual([]);
  expect(await playingEntries()).toEqual([]);
});

async function failCreate(failures: number) {
  const { id } = await reserve();
  const create = vi.spyOn(GameRoom.prototype, "createRated");
  for (let i = 0; i < failures; i++) create.mockRejectedValueOnce(new Error("届かない"));
  vi.spyOn(console, "error").mockImplementation(() => {});
  await tick();
  expect(create).toHaveBeenCalledTimes(3);
  for (const call of create.mock.calls) expect(call).toEqual(create.mock.calls[0]);
  return id;
}

test("createRated が 2 回失敗しても、同じ入力の 3 回目で組む", async () => {
  const id = await failCreate(2);
  expect(await rows()).toMatchObject([{ state: "matched" }, { state: "matched" }]);
  expect(await entries()).toHaveLength(2);
  expect(await room(id).ratedEntryStatus({ accountId: prefix + "a" })).toBe("playing");
});

test("createRated の結果が 3 回とも分からなければ、印を残して猶予のあとに組み直す", async () => {
  const id = await failCreate(3);
  expect(await rows()).toMatchObject([
    { state: "waiting", retry_at: Date.now() + ratedEntryGraceMs },
    { state: "waiting", retry_at: Date.now() + ratedEntryGraceMs },
  ]);
  expect(await entries()).toHaveLength(2);
  expect(await room(id).ratedEntryStatus({ accountId: prefix + "a" })).toBe("room_not_found");
  // 印の片付けがルームに尋ねて消す（ADR 0043 決定 9）。
  vi.setSystemTime(Date.now() + ratedEntryGraceMs);
  for (const account of ["a", "b"]) {
    await resolveRatedEntries(env.DB, prefix + account, {
      now: Date.now(),
      askRoom: (roomId, accountId) => room(roomId).ratedEntryStatus({ accountId }),
    });
  }
  expect(await entries()).toEqual([]);
  expect(await playingEntries()).toHaveLength(2);
  await resolvePlayingSeats(env.DB, [prefix + "a", prefix + "b"], {
    now: Date.now() + 1,
    askRoom: (roomId, playerId) => room(roomId).isPlaying({ playerId }),
  });
  expect(await playingEntries()).toEqual([]);
});

test("ルームを作れたあと matched にする前に起き直しても、同じルームで知らせる", async () => {
  const { id, accountIds } = await reserve();
  await env.DB.batch(
    accountIds.map((account) =>
      env.DB.prepare("INSERT INTO rated_entries VALUES (?, 'reversi', ?, ?)").bind(
        account,
        id,
        Date.now(),
      ),
    ),
  );
  const input = ratedInput(id, accountIds);
  const created = await room(id).createRated(input);
  assert(created.ok);
  await runInDurableObject(queue, (_, { storage }) => {
    saveProgress(storage.sql, id, { step: "create", input, attempts: 1 });
  });
  await evictDurableObject(queue);
  const create = vi.spyOn(GameRoom.prototype, "createRated");
  await tick();
  expect(create).toHaveBeenCalledExactlyOnceWith(input);
  expect(await rows()).toMatchObject([
    { state: "matched", room_id: id },
    { state: "matched", room_id: id },
  ]);
  expect((await snapshot(room(id))).rated?.aborted).toBe(false);
  expect(await entries()).toHaveLength(2);
});

test.each(["playing", "finished"])(
  "印が %s の人にルームを知らせて外し、相手の順番を保つ",
  async (status) => {
    const id = crypto.randomUUID();
    const game = room(id);
    const accountId = prefix + "a";
    const ids = [accountId, prefix + "other"];
    const created = await game.createRated({
      roomId: id,
      gameId: "reversi",
      settings: ratedQueueSettings.reversi.settings,
      seats: ids.map((playerId) => ({
        kind: "human",
        playerId,
        rating: 1500,
        games: 0,
        sigma: null,
      })),
    });
    assert(created.ok);
    await env.DB.prepare("INSERT INTO rated_entries VALUES (?, 'reversi', ?, 0)")
      .bind(accountId, id)
      .run();
    if (status === "finished") {
      for (const p of ids) await connect(game, p);
      const { startsAt } = await snapshot(game);
      assert(startsAt, JSON.stringify(await snapshot(game)));
      vi.setSystemTime(startsAt);
      await runAlarmLikeProduction(game);
      const resigned = await game.resign({ playerId: pendingPlayer(await snapshot(game)) });
      assert(resigned.ok, JSON.stringify(resigned));
    }
    const a = await join("a");
    await join("b");
    await tick();
    expect(await rows()).toMatchObject([{ state: "waiting", seq: 2 }]);
    expect(await a.closed).toMatchObject({ reason: "rated_in_progress" });
    expect(a.messages.at(-1)).toEqual({ type: "rated_in_progress", roomId: id, status });
    expect(await entries()).toEqual([{ account_id: accountId, room_id: id }]);
  },
);

test("4 人用のルームを作り、取りやめの知らせでつながった人を待ち順に戻す", async () => {
  queue = exports.MatchQueue.getByName("rated");
  for (const id of ["a", "b", "c", "d"]) await join(id, "four-reversi");
  await tick();
  const id = (await entries())[0]?.room_id;
  assert(id);
  const game = room(id);
  expect((await snapshot(game)).rated?.seats).toHaveLength(4);
  for (const player of ["d", "b"]) await connect(game, prefix + player);
  await game.leave({ playerId: prefix + "a" });
  await runAlarmLikeProduction(game);
  expect(await entries()).toEqual([]);
  expect(await rows()).toMatchObject([
    { account_id: prefix + "b", state: "waiting" },
    { account_id: prefix + "d", state: "waiting" },
  ]);
});

test("相手とのレート差が幅に入る時刻に Alarm で組む", async () => {
  const now = Date.now();
  await join("a");
  await join("b", "reversi", await ticket("b", "reversi", 1400));
  await tick();
  expect(await readAlarm(queue)).toBe(now + 5000);
  vi.setSystemTime(now + 5000);
  await runAlarmLikeProduction(queue);
  expect(await rows()).toMatchObject([{ state: "matched" }, { state: "matched" }]);
});

test("ルームが設定を断ったら行と印を消して記録する", async () => {
  const { a } = await reserve();
  vi.spyOn(GameRoom.prototype, "createRated").mockResolvedValueOnce({
    ok: false,
    error: { code: "invalid_rated_room" },
  });
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  await tick();
  expect(await rows()).toEqual([]);
  expect(await entries()).toEqual([]);
  expect(await a.closed).toMatchObject({ code: 1011 });
  expect(log).toHaveBeenCalledWith(expect.objectContaining({ code: "invalid_rated_room" }));
});

const fillMs = ratedQueueSettings["four-shogi"].fillAfterMs;
const fourShogiTier = "four-shogi-rated-6-v1";

async function expectSeats(ids: string[], cpuCount: number, tierId = fourShogiTier) {
  const [first] = await rows();
  assert(first?.room_id);
  const roomId = first.room_id;
  expect(await rows()).toMatchObject(
    ids.map((id) => ({ account_id: prefix + id, state: "matched", room_id: roomId })),
  );
  expect(await entries()).toEqual(ids.map((id) => ({ account_id: prefix + id, room_id: roomId })));
  const game = room(roomId);
  const { seats, startsAt } = await snapshot(game);
  expect(seats).toHaveLength(ids.length + cpuCount);
  expect(seats.filter((seat) => seat?.kind === "cpu")).toEqual(
    Array.from({ length: cpuCount }, () => ({ kind: "cpu", level: { rated: tierId } })),
  );
  expect(
    seats.flatMap((seat) => (seat?.kind === "human" ? [seat.playerId] : [])).toSorted(),
  ).toEqual(ids.map((id) => prefix + id));
  expect(startsAt).toBeNull();
  return game;
}

test.each([["a"], ["a", "b"], ["a", "b", "c"]].map((ids) => [ids] as const))(
  "四人将棋で人間 %j の席を 20 秒で補充する",
  async (ids) => {
    const now = Date.now();
    for (const id of ids) await join(id, "four-shogi");
    await tick();
    expect(await readAlarm(queue)).toBe(now + fillMs);
    vi.setSystemTime(now + fillMs - 1);
    expect(await entries()).toEqual([]);
    vi.setSystemTime(now + fillMs);
    expect(await runAlarmLikeProduction(queue)).toBe(true);
    await expectSeats(ids, 4 - ids.length);
  },
);

test("補充の組の記録から起き直すと、席順と段をそのまま使う", async () => {
  const a = await join("a", "four-shogi");
  const id = crypto.randomUUID();
  const accountId = prefix + "a";
  const tierId = "four-shogi-rated-4-v1";
  await runInDurableObject(queue, (_, { storage }) => {
    storage.sql.exec("UPDATE players SET state='matching',room_id=?", id);
    saveProgress(storage.sql, id, {
      step: "entries",
      gameId: "four-shogi",
      settings: ratedQueueSettings["four-shogi"].settings,
      accountIds: [accountId],
      order: [null, accountId, null, null],
      tierId,
    });
  });
  await evictDurableObject(queue);
  await tick();
  await a.closed;
  const game = await expectSeats(["a"], 3, tierId);
  expect((await snapshot(game)).seats[1]).toEqual({ kind: "human", playerId: accountId });
});

test.each([1, 0])("補充の %i ミリ秒前に 4 人目が並ぶと人間どうしで組む", async (before) => {
  const now = Date.now();
  for (const id of ["a", "b", "c"]) await join(id, "four-shogi");
  await tick();
  vi.setSystemTime(now + fillMs - before);
  await join("d", "four-shogi");
  vi.setSystemTime(now + fillMs);
  expect(await runAlarmLikeProduction(queue)).toBe(true);
  await expectSeats(["a", "b", "c", "d"], 0);
});

// ルームを作る直前で止め、待ち行列側の操作を割り込ませる。
async function duringCpuCreate(interleave: (roomId: string) => Promise<void>) {
  const createRated = GameRoom.prototype.createRated;
  let id: string | undefined;
  let resumed = false;
  const isResumed = () => resumed;
  const spy = vi.spyOn(GameRoom.prototype, "createRated").mockImplementationOnce(async function (
    this: GameRoom,
    input,
  ) {
    id = input.roomId;
    // 別の Durable Object で作った Promise を待たず、同じ部屋の文脈で続ける。
    // vi.waitFor は偽の Date を待つたびに進め、並行する interleave の時刻をずらすので使わない。
    while (!isResumed()) await scheduler.wait(1);
    return createRated.call(this, input);
  });
  vi.setSystemTime(Date.now() + fillMs);
  const alarm = runAlarmLikeProduction(queue);
  try {
    await vi.waitFor(() => assert(id), { interval: 1 });
    assert(id);
    await interleave(id);
  } finally {
    resumed = true;
    expect(await alarm).toBe(true);
  }
  expect(spy).toHaveBeenCalledTimes(1);
  return id;
}

test("補充の組を作っている間に並んだ人は別に待つ", async () => {
  await join("a", "four-shogi");
  const id = await duringCpuCreate(async (roomId) => {
    await join("b", "four-shogi");
    expect(await rows()).toMatchObject([
      { account_id: prefix + "a", state: "matching", room_id: roomId },
      { account_id: prefix + "b", state: "waiting", room_id: null },
    ]);
  });
  await tick();
  expect(await rows()).toMatchObject([
    { account_id: prefix + "a", state: "matched", room_id: id },
    { account_id: prefix + "b", state: "waiting", room_id: null },
  ]);
  expect(await entries()).toEqual([{ account_id: prefix + "a", room_id: id }]);
});

test("補充の組を作っている間の cancel は、開始前の退室で取りやめる", async () => {
  queue = exports.MatchQueue.getByName("rated");
  const a = await join("a", "four-shogi");
  const id = await duringCpuCreate(async () => {
    a.ws.send("cancel");
    expect(await a.closed).toMatchObject({ reason: "cancelled" });
  });
  const game = room(id);
  expect((await snapshot(game)).rated?.aborted).toBe(true);
  await runAlarmLikeProduction(game);
  expect((await rows()).filter((row) => row.account_id === prefix + "a")).toEqual([]);
  expect(await entries()).toEqual([]);
  expect(await playingEntries()).toEqual([]);
});

test("補充の組を作っている間に切れたら、ルームの期限で取りやめる", async () => {
  queue = exports.MatchQueue.getByName("rated");
  const a = await join("a", "four-shogi");
  const id = await duringCpuCreate(async () => {
    a.ws.close();
    await waitWithFrozenDate(async () =>
      expect((await rows()).find((row) => row.account_id === prefix + "a")).toMatchObject({
        state: "matching",
        disconnected_at: Date.now(),
      }),
    );
  });
  const game = room(id);
  const { rated } = await snapshot(game);
  assert(rated?.startDeadline);
  expect(rated.aborted).toBe(false);
  expect(await entries()).toEqual([{ account_id: prefix + "a", room_id: id }]);
  vi.setSystemTime(rated.startDeadline);
  expect(await runAlarmLikeProduction(game)).toBe(true);
  expect(await game.ratedEntryStatus({ accountId: prefix + "a" })).toBe("room_not_found");
  expect((await rows()).filter((row) => row.account_id === prefix + "a")).toEqual([]);
  expect(await entries()).toEqual([]);
  expect(await playingEntries()).toEqual([]);
});

test.each(["退会", "利用停止"])("補充の組で %s の人を外し、その組の印を消す", async (reason) => {
  const accountId = prefix + "b";
  if (reason === "退会") {
    await env.DB.prepare("INSERT INTO deleted_accounts (account_id,deleted_at) VALUES (?,0)")
      .bind(accountId)
      .run();
  } else {
    await env.DB.batch([
      env.DB.prepare("INSERT INTO accounts (id, created_at) VALUES (?, 0)").bind(accountId),
      env.DB.prepare(
        "INSERT INTO account_suspensions (account_id, reason, starts_at, admin_id) VALUES (?, 'other', 0, 'admin')",
      ).bind(accountId),
    ]);
  }

  const a = await join("a", "four-shogi");
  const b = await join("b", "four-shogi");
  const create = vi.spyOn(GameRoom.prototype, "createRated");
  vi.setSystemTime(Date.now() + fillMs);
  expect(await runAlarmLikeProduction(queue)).toBe(true);
  expect(await b.closed).toMatchObject({ reason: "account_deleted" });
  expect(await rows()).toMatchObject([
    { account_id: prefix + "a", state: "waiting", room_id: null },
  ]);
  expect(create).not.toHaveBeenCalled();
  expect(await entries()).toEqual([]);
  a.ws.send("cancel");
  await a.closed;
});

test("開始の停止中は補充せず、解除後に補充する", async () => {
  await startSwitch().pause(Date.now() + 60_000);
  const a = await join("a", "four-shogi");
  vi.setSystemTime(Date.now() + fillMs);
  expect(await runAlarmLikeProduction(queue)).toBe(true);
  await expect
    .poll(() => a.messages.at(-1))
    .toEqual({
      type: "waiting",
      others: 0,
      paused: true,
      cpuFill: true,
    });
  expect(await entries()).toEqual([]);
  // 心拍の期限より先の再試行まで待てるようにつなぎ直す。
  await join("a", "four-shogi");
  await startSwitch().resume();
  vi.setSystemTime(Date.now() + 30_000);
  expect(await runAlarmLikeProduction(queue)).toBe(true);
  await expectSeats(["a"], 3);
});

test("入口を閉じても補充中の組は終わり、その後の補充は止める", async () => {
  await join("a", "four-shogi");
  try {
    const id = await duringCpuCreate(async () => {
      await join("b", "four-shogi");
      openGames.delete("four-shogi");
    });
    vi.setSystemTime(Date.now() + fillMs);
    expect(await runAlarmLikeProduction(queue)).toBe(true);
    expect(await entries()).toEqual([{ account_id: prefix + "a", room_id: id }]);
    expect(await rows()).toMatchObject([
      { account_id: prefix + "a", state: "matched", room_id: id },
      { account_id: prefix + "b", state: "waiting", room_id: null },
    ]);
  } finally {
    openGames.add("four-shogi");
  }
});

test("段の表によって cpuFill を知らせ、段のない二人リバーシでは 20 秒たっても待つ", async () => {
  const shogi = await join("a", "four-shogi");
  const reversi = await join("b", "reversi");
  await expect
    .poll(() => shogi.messages.at(-1))
    .toEqual({
      type: "waiting",
      others: 0,
      paused: false,
      cpuFill: true,
    });
  await expect
    .poll(() => reversi.messages.at(-1))
    .toEqual({
      type: "waiting",
      others: 0,
      paused: false,
      cpuFill: false,
    });
  vi.setSystemTime(Date.now() + fillMs);
  expect(await runAlarmLikeProduction(queue)).toBe(true);
  expect(await rows()).toMatchObject([
    { account_id: prefix + "a", state: "matched" },
    { account_id: prefix + "b", state: "waiting", room_id: null },
  ]);
  expect(await entries()).toMatchObject([{ account_id: prefix + "a" }]);
});

test("2 人用の段を待ち行列とルームの両方が同じゲームの定義から読む", async () => {
  const game = findGame("reversi");
  assert(game);
  const tierId = "reversi-rated-1-v1";
  Object.defineProperty(game, "ratedCpu", {
    configurable: true,
    value: { tiers: [{ id: tierId, rating: 1600 }], choose: () => null },
  });
  try {
    const now = Date.now();
    await join("a");
    await tick();
    const at = now + ratedQueueSettings.reversi.fillAfterMs;
    expect(await readAlarm(queue)).toBe(at);
    vi.setSystemTime(at);
    expect(await runAlarmLikeProduction(queue)).toBe(true);
    await expectSeats(["a"], 1, tierId);
  } finally {
    Reflect.deleteProperty(game, "ratedCpu");
  }
});

async function waitingRoom(ids: string[]) {
  const roomId = prefix + "-waiting";
  const game = room(roomId);
  assert(
    (await game.create({ roomId, name: "ルーム", gameId: "reversi", hostId: prefix + ids[0] })).ok,
  );
  for (const id of ids) assert((await game.join({ playerId: prefix + id })).ok);
  await runAlarmLikeProduction(game);
  return { roomId, game };
}

test("レート戦に組まれた 2 人が待機席から外れ、空のルームは片付く", async () => {
  const { roomId, game } = await waitingRoom(["a", "b"]);
  const id = await match();
  expect(await room(id).isPlaying({ playerId: prefix + "a" })).toBe(true);
  await expect
    .poll(async () => {
      const current = await game.snapshot({ playerId: null });
      return current.ok ? current.value.seats.every((seat) => seat === null) : true;
    })
    .toBe(true);
  await runAlarmLikeProduction(game);
  expect(await game.snapshot({ playerId: null })).toEqual({
    ok: false,
    error: { code: "room_not_found" },
  });
  expect(
    await env.DB.prepare("SELECT 1 FROM open_rooms WHERE room_id = ?").bind(roomId).first(),
  ).toBeNull();
});

test("レート戦に組まれたホストが待機席から外れ、残る人がホストになる", async () => {
  const { game } = await waitingRoom(["a", "c"]);
  await connect(game, prefix + "c");
  await match();
  await expect
    .poll(async () => (await snapshot(game)).seats)
    .toEqual([null, { kind: "human", playerId: prefix + "c" }]);
  expect((await snapshot(game)).hostId).toBe(prefix + "c");
});

async function countdownRace() {
  const { roomId, game } = await waitingRoom(["a", "c"]);
  await connect(game, prefix + "c");
  for (const id of ["a", "c"])
    assert((await game.ready({ playerId: prefix + id, ready: true })).ok);
  await join("b");
  const a = await join("a");
  vi.setSystemTime(Date.now() + 3_000);
  return { roomId, game, a };
}

test("秒読み中にレート戦が印を先に書くと、ふつうのルームは始まらない", async () => {
  const { game } = await countdownRace();
  await tick();
  await runAlarmLikeProduction(game);
  expect((await snapshot(game)).status).toBe("waiting");
  await expect.poll(async () => (await snapshot(game)).seats[0]).toBeNull();
  expect((await rows()).map((row) => row.state)).toEqual(["matched", "matched"]);
});

test("秒読み中のルームが印を先に書くと、レート戦では本人だけが外れる", async () => {
  const { roomId, game, a } = await countdownRace();
  await runAlarmLikeProduction(game);
  await tick();
  expect((await snapshot(game)).status).toBe("playing");
  expect(await a.closed).toMatchObject({ reason: "rated_in_progress" });
  expect(a.messages.at(-1)).toEqual({ type: "rated_in_progress", status: "playing", roomId });
  expect(await rows()).toMatchObject([{ account_id: prefix + "b", state: "waiting" }]);
});
